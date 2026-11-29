import mongoose from 'mongoose';
import { z } from 'zod';
import { Conversation, Message } from '../../../lib/models.js';
import {
  prepareApiRequest,
  enforceRateLimit,
  readJsonBody,
  validationError,
  sendJson,
  serverError,
} from '../../../lib/http.js';
import { authenticateRequest, requireVerifiedEmail } from '../../../lib/auth.js';

const createSchema = z.object({
  text: z.string().trim().min(1).max(4000),
}).strict();

export default async function handler(req, res) {
  if (!await prepareApiRequest(req, res, ['GET', 'POST'])) return;

  try {
    const user = await authenticateRequest(req, res);
    if (!user) return;
    if (!requireVerifiedEmail(user, res)) return;

    if (!await enforceRateLimit(req, res, 'messages', req.method === 'POST' ? 30 : 90)) return;

    const conversationId = String(req.query.id || '');
    if (!mongoose.isValidObjectId(conversationId)) {
      return sendJson(res, 400, { error: { code: 'INVALID_CONVERSATION', message: 'Conversation ID is invalid.' } });
    }

    const conversation = await Conversation.findOne({
      _id: conversationId,
      members: user._id,
    }).select('_id members');

    if (!conversation) {
      return sendJson(res, 404, { error: { code: 'CONVERSATION_NOT_FOUND', message: 'Conversation not found.' } });
    }

    if (req.method === 'GET') {
      const limitRaw = Number(req.query.limit || 50);
      const limit = Number.isInteger(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 50;
      const filter = { conversationId: conversation._id, deletedAt: null };

      if (req.query.before) {
        const cursor = String(req.query.before);
        const separatorIndex = cursor.lastIndexOf('|');
        const beforeValue = separatorIndex >= 0 ? cursor.slice(0, separatorIndex) : cursor;
        const beforeId = separatorIndex >= 0 ? cursor.slice(separatorIndex + 1) : null;
        const before = new Date(beforeValue);

        if (
          Number.isNaN(before.getTime()) ||
          (beforeId !== null && !mongoose.isValidObjectId(beforeId))
        ) {
          return sendJson(res, 400, { error: { code: 'INVALID_CURSOR', message: 'Message cursor is invalid.' } });
        }

        if (beforeId) {
          filter.$or = [
            { createdAt: { $lt: before } },
            { createdAt: before, _id: { $lt: new mongoose.Types.ObjectId(beforeId) } },
          ];
        } else {
          // Accept timestamp-only cursors from older clients during the transition.
          filter.createdAt = { $lt: before };
        }
      }

      const descending = await Message.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit)
        .populate('senderId', 'displayName handle avatarUrl')
        .lean();

      const page = descending.reverse();
      const ids = page.map((message) => message._id);
      if (ids.length > 0) {
        await Message.updateMany(
          { _id: { $in: ids }, senderId: { $ne: user._id } },
          { $addToSet: { readBy: user._id } },
        );
      }

      return sendJson(res, 200, {
        messages: page.map((message) => ({
          id: message._id.toString(),
          conversationId: message.conversationId.toString(),
          sender: message.senderId ? {
            id: message.senderId._id.toString(),
            displayName: message.senderId.displayName,
            handle: message.senderId.handle,
            avatarUrl: message.senderId.avatarUrl || null,
          } : null,
          text: message.text,
          readBy: [...new Set([...(message.readBy || []).map((id) => id.toString()), user._id.toString()])],
          createdAt: message.createdAt,
          editedAt: message.editedAt,
        })),
        nextCursor: page.length === limit
          ? page[0].createdAt.toISOString() + '|' + page[0]._id.toString()
          : null,
      });
    }

    const parsed = createSchema.safeParse(readJsonBody(req));
    if (!parsed.success) return validationError(res, parsed.error.issues);

    const created = await Message.create({
      conversationId: conversation._id,
      senderId: user._id,
      text: parsed.data.text,
      readBy: [user._id],
    });

    await Conversation.updateOne(
      { _id: conversation._id, members: user._id },
      {
        $set: {
          lastMessageAt: created.createdAt,
          lastMessagePreview: parsed.data.text.slice(0, 160),
          lastMessageSender: user._id,
        },
      },
    );

    return sendJson(res, 201, {
      message: {
        id: created._id.toString(),
        conversationId: created.conversationId.toString(),
        sender: {
          id: user._id.toString(),
          displayName: user.displayName,
          handle: user.handle,
          avatarUrl: user.avatarUrl || null,
        },
        text: created.text,
        readBy: [user._id.toString()],
        createdAt: created.createdAt,
      },
    });
  } catch (error) {
    return serverError(res, error, 'conversations/messages');
  }
}
