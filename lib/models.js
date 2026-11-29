import mongoose from 'mongoose';

const { Schema } = mongoose;
const objectId = Schema.Types.ObjectId;

const userSchema = new Schema({
  email: { type: String, required: true, lowercase: true, trim: true, unique: true, maxlength: 254, index: true },
  passwordHash: { type: String, required: true, select: false },
  displayName: { type: String, required: true, trim: true, minlength: 2, maxlength: 40 },
  handle: { type: String, required: true, lowercase: true, trim: true, unique: true, minlength: 3, maxlength: 24, match: /^[a-z0-9_]+$/ },
  avatarUrl: { type: String, default: null, maxlength: 2048 },
  emailVerifiedAt: { type: Date, default: null },
  authVersion: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ['active', 'suspended', 'deleted'], default: 'active', index: true },
}, { timestamps: true, versionKey: false });

const refreshSessionSchema = new Schema({
  userId: { type: objectId, ref: 'User', required: true, index: true },
  tokenHash: { type: String, required: true, unique: true, select: false },
  authVersion: { type: Number, default: 0, min: 0 },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  revokedAt: { type: Date, default: null },
  userAgent: { type: String, default: null, maxlength: 512 },
  ipHash: { type: String, default: null, maxlength: 64 },
}, { timestamps: true, versionKey: false });

const conversationSchema = new Schema({
  members: [{ type: objectId, ref: 'User', required: true, index: true }],
  pairKey: { type: String, unique: true, sparse: true, index: true },
  createdBy: { type: objectId, ref: 'User', required: true },
  lastMessageAt: { type: Date, default: null, index: true },
  lastMessagePreview: { type: String, default: '', maxlength: 160 },
  lastMessageSender: { type: objectId, ref: 'User', default: null },
}, { timestamps: true, versionKey: false });

const messageSchema = new Schema({
  conversationId: { type: objectId, ref: 'Conversation', required: true, index: true },
  senderId: { type: objectId, ref: 'User', required: true, index: true },
  text: { type: String, required: true, trim: true, minlength: 1, maxlength: 4000 },
  readBy: [{ type: objectId, ref: 'User' }],
  editedAt: { type: Date, default: null },
  deletedAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

messageSchema.index({ conversationId: 1, createdAt: -1, _id: -1 });

const rateLimitSchema = new Schema({
  key: { type: String, required: true, unique: true },
  count: { type: Number, required: true, default: 0 },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, { versionKey: false });

const securityTokenSchema = new Schema({
  userId: { type: objectId, ref: 'User', required: true, index: true },
  purpose: { type: String, enum: ['email_verification', 'password_reset'], required: true },
  tokenHash: { type: String, required: true, unique: true, select: false },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  consumedAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

securityTokenSchema.index({ userId: 1, purpose: 1, createdAt: -1 });

export const User = mongoose.models.User || mongoose.model('User', userSchema);
export const RefreshSession = mongoose.models.RefreshSession || mongoose.model('RefreshSession', refreshSessionSchema);
export const Conversation = mongoose.models.Conversation || mongoose.model('Conversation', conversationSchema);
export const Message = mongoose.models.Message || mongoose.model('Message', messageSchema);
export const RateLimit = mongoose.models.RateLimit || mongoose.model('RateLimit', rateLimitSchema);
export const SecurityToken = mongoose.models.SecurityToken || mongoose.model('SecurityToken', securityTokenSchema);
