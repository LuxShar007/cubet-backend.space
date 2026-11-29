import mongoose from 'mongoose';
import { z } from 'zod';
import { Conversation, User } from '../../lib/models.js';
import {
  prepareApiRequest,
  enforceRateLimit,
  readJsonBody,
  validationError,
  sendJson,
  serverError,
} from '../../lib/http.js';
import { authenticateRequest, requireVerifiedEmail } from '../../lib/auth.js';

const createSchema = z.object({
  participantId: z.string().regex(/^[a-f\d]{24}$/i),
}).strict();

function serializeConversation(conversation, currentUserId) {
  const members = (conversation.members || []).map((member) => ({
    id: member._id?.toString?.() || member.toString(),
    displayName: member.displayName || 'Cubet member',
    handle: member.handle || null,
    avatarUrl: member.avatarUrl || null,
  }));
  return {
    id: conversation._id.toString(),
    members,
    otherMembers: members.filter((member) => member.id !== currentUserId),
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    lastMessageAt: conversation.lastMessageAt,
    lastMessagePreview: conversation.lastMessagePreview || '',
    lastMessageSender: conversation.lastMessageSender?.toString?.() || null,
  };
}

export default async function handler(req, res) {
  if (!await prepareApiRequest(req, res, ['GET', 'POST'])) return;

  try {
    const user = await authenticateRequest(req, res);
    if (!user) return;
    if (!requireVerifiedEmail(user, res)) return;

    if (!await enforceRateLimit(req, res, 'conversations', req.method === 'POST' ? 20 : 60)) return;

    if (req.method === 'GET') {
      const items = await Conversation.find({ members: user._id })
        .sort({ lastMessageAt: -1, updatedAt: -1 })
        .limit(100)
        .populate('members', 'displayName handle avatarUrl')
        .lean();

      return sendJson(res, 200, {
        conversations: items.map((item) => serializeConversation(item, user._id.toString())),
      });
    }

    const parsed = createSchema.safeParse(readJsonBody(req));
    if (!parsed.success) return validationError(res, parsed.error.issues);

    const participantId = parsed.data.participantId;
    if (participantId === user._id.toString()) {
      return sendJson(res, 400, { error: { code: 'INVALID_PARTICIPANT', message: 'You cannot start a conversation with yourself.' } });
    }

    const participant = await User.findOne({ _id: participantId, status: 'active' });
    if (!participant) {
      return sendJson(res, 404, { error: { code: 'USER_NOT_FOUND', message: 'That Cubet member could not be found.' } });
    }

    const memberIds = [user._id.toString(), participant._id.toString()].sort();
    const pairKey = memberIds.join(':');
    let conversation = await Conversation.findOne({ pairKey });

    if (!conversation) {
      try {
        conversation = await Conversation.create({
          members: memberIds.map((id) => new mongoose.Types.ObjectId(id)),
          pairKey,
          createdBy: user._id,
        });
      } catch (error) {
        if (error?.code !== 11000) throw error;
        conversation = await Conversation.findOne({ pairKey });
      }
    }

    const populated = await Conversation.findById(conversation._id)
      .populate('members', 'displayName handle avatarUrl')
      .lean();

    return sendJson(res, 200, {
      conversation: serializeConversation(populated, user._id.toString()),
    });
  } catch (error) {
    return serverError(res, error, 'conversations');
  }
}
