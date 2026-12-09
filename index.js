require('dotenv').config();

const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const mongoose = require('mongoose');

const app = express();
app.set('trust proxy', 1);

const server = http.createServer(app);

const io = new Server(server, {
  maxHttpBufferSize: 10e6,
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

const PORT = process.env.PORT || 3000;

function getRtcIceServers() {
  const list = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ];
  if (process.env.TURN_URL) {
    list.push({
      urls: process.env.TURN_URL,
      username: process.env.TURN_USERNAME || '',
      credential: process.env.TURN_PASSWORD || ''
    });
  }
  return list;
}

const MONGODB_URI = process.env.MONGODB_URI || '';
const AUTH_SECRET = crypto
  .createHash('sha256')
  .update(process.env.AUTH_SECRET || MONGODB_URI || 'hamsohbat_dev_secret_change_in_prod')
  .digest('hex');

const ADMIN_SECRET = crypto
  .createHash('sha256')
  .update(AUTH_SECRET + ':admin_moderation_v1')
  .digest('hex');

const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || '').trim();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

// ==================== MONGODB SETUP ====================
if (!MONGODB_URI) {
  console.warn('WARNING: MONGODB_URI environment variable is not set!');
} else {
  mongoose.connect(MONGODB_URI, {
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 5000
  })
    .then(() => console.log('Connected to MongoDB'))
    .catch((err) => console.error('MongoDB connection error:', err.message));
}

const postSchema = new mongoose.Schema({
  id: { type: String, required: true },
  text: { type: String, default: '' },
  image: { type: String, default: '' },
  likes: { type: Number, default: 0 },
  createdAt: { type: Number, default: Date.now }
}, { _id: false });

const notificationSchema = new mongoose.Schema({
  id: { type: String, required: true },
  type: { type: String, required: true },
  fromName: { type: String, default: '' },
  meta: { type: String, default: '' },
  read: { type: Boolean, default: false },
  createdAt: { type: Number, default: Date.now }
}, { _id: false });

const userSchema = new mongoose.Schema({
  uid: { type: String, required: true, unique: true, index: true },
  username: { type: String, maxlength: 24 },
  usernameLower: { type: String, unique: true, sparse: true, index: true },
  phone: { type: String, unique: true, sparse: true, index: true },
  passwordHash: { type: String },
  profileCompleted: { type: Boolean, default: false },
  name: { type: String, default: 'User', maxlength: 40 },
  age: { type: Number, default: 20, min: 18, max: 99 },
  province: { type: String, default: 'kabul', maxlength: 40 },
  job: { type: String, default: 'other', maxlength: 40 },
  mood: { type: String, default: 'chatting', maxlength: 40 },
  allowCalls: { type: Boolean, default: true },
  banner: { type: String, default: '' },
  bannerPreset: { type: String, default: 'classic', maxlength: 30 },
  profileTheme: { type: String, default: 'classic', maxlength: 30 },
  avatarFrame: { type: String, default: 'none', maxlength: 30 },
  customStatus: { type: String, default: '', maxlength: 60 },
  bio: { type: String, default: '', maxlength: 250 },
  tags: { type: [String], default: [] },
  avatar: { type: String, default: '' },
  likes: { type: Number, default: 0 },
  receivedGifts: {
    flower: { type: Number, default: 0 },
    coffee: { type: Number, default: 0 },
    gem: { type: Number, default: 0 },
    star: { type: Number, default: 0 },
    crown: { type: Number, default: 0 }
  },
  sentGiftsCount: { type: Number, default: 0 },
  bonusXp: { type: Number, default: 0 },
  wallet: {
    inventory: {
      flower: { type: Number, default: 3 },
      coffee: { type: Number, default: 3 },
      gem: { type: Number, default: 1 },
      star: { type: Number, default: 2 },
      crown: { type: Number, default: 1 }
    },
    lastDailyClaim: { type: Number, default: 0 },
    streak: { type: Number, default: 0 },
    maxStreak: { type: Number, default: 0 }
  },
  posts: { type: [postSchema], default: [] },
  savedUids: { type: [String], default: [] },
  blockedUids: { type: [String], default: [] },
  notifications: { type: [notificationSchema], default: [] },
  isVerified: { type: Boolean, default: false, index: true },
  verificationStatus: {
    type: String,
    enum: ['none', 'pending', 'verified', 'rejected'],
    default: 'none',
    index: true
  },
  verificationNote: { type: String, default: '', maxlength: 250 },
  verificationDocFront: { type: String, default: '' },
  verificationDocBack: { type: String, default: '' },
  verificationSelfie: { type: String, default: '' },
  verifiedAt: { type: Date, default: null },
  reportCount: { type: Number, default: 0, index: true },
  isBanned: { type: Boolean, default: false, index: true },
  banReason: { type: String, default: '', maxlength: 300 },
  bannedAt: { type: Date, default: null },
  lastSeen: { type: Date, default: Date.now }
}, { timestamps: true });

const evidenceItemSchema = new mongoose.Schema({
  senderUid: { type: String, default: '' },
  senderName: { type: String, default: '' },
  text: { type: String, default: '' },
  ts: { type: Number, default: Date.now }
}, { _id: false });

const reportSchema = new mongoose.Schema({
  reporterUid: { type: String, required: true, index: true },
  reportedUid: { type: String, required: true, index: true },
  reason: { type: String, default: 'other', index: true },
  details: { type: String, default: '' },
  evidence: { type: [evidenceItemSchema], default: [] },
  status: {
    type: String,
    enum: ['pending', 'action_taken', 'dismissed'],
    default: 'pending',
    index: true
  },
  adminNote: { type: String, default: '', maxlength: 500 },
  reviewedBy: { type: String, default: '' },
  reviewedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 90 }
});

const User = mongoose.model('User', userSchema);
const Report = mongoose.model('Report', reportSchema);

const conversationSchema = new mongoose.Schema({
  pairKey: { type: String, required: true, unique: true, index: true },
  uids: { type: [String], required: true, index: true },
  messages: [{
    id: String,
    senderUid: String,
    type: { type: String, default: 'text' },
    content: String,
    timestamp: Number
  }],
  lastUpdated: { type: Date, default: Date.now }
}, { timestamps: true });

const Conversation = mongoose.model('Conversation', conversationSchema);

const groupMessageSchema = new mongoose.Schema({
  id: { type: String, required: true, index: true },
  gid: { type: String, required: true, index: true },
  senderUid: { type: String, required: true },
  senderName: { type: String, default: 'User' },
  senderAvatar: { type: String, default: '' },
  senderVerified: { type: Boolean, default: false },
  senderFrame: { type: String, default: 'none' },
  type: { type: String, enum: ['text', 'image', 'audio', 'system', 'poll'], default: 'text' },
  content: { type: String, default: '' },
  duration: { type: Number, default: 0 },
  replyTo: { type: mongoose.Schema.Types.Mixed, default: null },
  poll: { type: mongoose.Schema.Types.Mixed, default: null },
  reactions: { type: mongoose.Schema.Types.Mixed, default: {} },
  edited: { type: Boolean, default: false },
  deleted: { type: Boolean, default: false },
  timestamp: { type: Number, default: Date.now, index: true },
  expiresAt: { type: Date, default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), expires: 0 }
});

const groupSchema = new mongoose.Schema({
  gid: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true, maxlength: 40 },
  description: { type: String, default: '', maxlength: 160 },
  avatar: { type: String, default: '' },
  themeColor: { type: String, default: 'classic', maxlength: 24 },
  creatorUid: { type: String, required: true, index: true },
  adminUids: { type: [String], default: [] },
  memberUids: { type: [String], default: [], index: true },
  pinnedText: { type: String, default: '', maxlength: 140 },
  lastMessagePreview: { type: String, default: '', maxlength: 100 },
  lastActivity: { type: Number, default: Date.now, index: true }
}, { timestamps: true });

const Group = mongoose.model('Group', groupSchema);
const GroupMessage = mongoose.model('GroupMessage', groupMessageSchema);

const GROUP_FUN_TOPICS = [
  { fa: 'بهترین غذایی که این هفته خورده‌اید چه بوده؟ 🍛', en: 'What is the best meal you had this week? 🍛' },
  { fa: 'اگر همین الان می‌توانستید به یک شهر سفر کنید، کجا می‌رفتید؟ ✈️', en: 'If you could travel anywhere right now, where would you go? ✈️' },
  { fa: 'اولین کاری که صبح بعد از بیدار شدن انجام می‌دهید چیست؟ ☀️', en: 'What is the first thing you do after waking up? ☀️' },
  { fa: 'آهنگ یا فیلمی که اخیراً رویش قفل کرده‌اید؟ 🎶', en: 'A song or movie you have been obsessed with lately? 🎶' },
  { fa: 'چای سبز یا قهوه؟ چرا؟ ☕', en: 'Green tea or coffee, and why? ☕' },
  { fa: 'یک مهارت عجیب یا جالب که بلدید چیست؟ ✨', en: 'What is a cool or unusual skill you have? ✨' },
  { fa: 'خنده‌دارترین خاطره‌ای که هیچ‌وقت یادتان نمی‌رود؟ 😂', en: 'Funniest memory you will never forget? 😂' }
];

async function buildGroupPayload(groupDoc) {
  if (!groupDoc) return null;
  const memberDocs = await User.find({
    uid: { $in: groupDoc.memberUids || [] },
    isBanned: { $ne: true }
  })
    .select('uid username profileCompleted isVerified allowCalls banner bannerPreset profileTheme avatarFrame customStatus name age province job mood bio tags avatar likes receivedGifts posts reportCount sentGiftsCount bonusXp wallet.streak wallet.maxStreak')
    .lean();

  const members = memberDocs.map((d) => ({
    ...toPublicProfile(d),
    online: isUserOnline(d.uid)
  }));

  return {
    gid: groupDoc.gid,
    name: groupDoc.name,
    description: groupDoc.description || '',
    avatar: groupDoc.avatar || '',
    themeColor: groupDoc.themeColor || 'classic',
    creatorUid: groupDoc.creatorUid,
    adminUids: Array.isArray(groupDoc.adminUids) ? groupDoc.adminUids : [],
    memberUids: Array.isArray(groupDoc.memberUids) ? groupDoc.memberUids : [],
    members,
    pinnedText: groupDoc.pinnedText || '',
    lastMessagePreview: groupDoc.lastMessagePreview || '',
    lastActivity: groupDoc.lastActivity || Date.now()
  };
}

// ==================== MULTI-DEVICE LIVE SESSION STATE ====================
const sessions = new Map(); // uid -> session object
const socketToUid = new Map(); // socket.id -> uid
const queue = []; // array of uids
const pendingInvites = new Map(); // targetUid -> { fromUid, createdAt }
const VALID_GIFTS = new Set(['flower', 'coffee', 'gem', 'star', 'crown']);

function getOrCreateSession(uid) {
  let session = sessions.get(uid);
  if (!session) {
    session = {
      uid,
      sockets: new Set(),
      profile: null,
      partnerUid: null,
      lastPartnerUid: null,
      isDirectChat: false,
      likedInCurrentChat: false,
      likedPostIds: new Set(),
      inQueue: false,
      filters: sanitizeFilters({}),
      blockedUids: new Set(),
      msgTimestamps: [],
      recentMessages: [],
      chatMessages: [],
      lastSearchAt: 0,
      activeGame: null,
      lastGameAt: 0,
      activeCall: null,
      lastCallAt: 0,
      callCooldownUntil: 0,
      unopenedViewOnceIds: new Set()
    };
    sessions.set(uid, session);
  }
  return session;
}

function isUserOnline(uid) {
  const s = sessions.get(uid);
  return Boolean(s && s.sockets.size > 0);
}

function getOnlineUserCount() {
  let count = 0;
  for (const s of sessions.values()) {
    if (s.sockets.size > 0) count++;
  }
  return count;
}

function emitToUid(uid, event, payload, exceptSocketId = null) {
  const s = sessions.get(uid);
  if (!s) return;
  for (const sid of s.sockets) {
    if (exceptSocketId && sid === exceptSocketId) continue;
    io.to(sid).emit(event, payload);
  }
}

// ==================== SECURITY, AUTH & RATE LIMITING ====================
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/favicon.ico', (req, res) => res.sendFile(path.join(__dirname, 'public', 'favicon.svg')));

const rateBuckets = new Map();

function peekRateLimit(key, maxHits, windowMs) {
  const now = Date.now();
  const arr = rateBuckets.get(key);
  if (!arr) return true;
  while (arr.length && now - arr[0] > windowMs) arr.shift();
  return arr.length < maxHits;
}

function recordRateHit(key, windowMs) {
  const now = Date.now();
  let arr = rateBuckets.get(key);
  if (!arr) {
    arr = [];
    rateBuckets.set(key, arr);
  }
  while (arr.length && now - arr[0] > windowMs) arr.shift();
  arr.push(now);
}

setInterval(() => {
  const now = Date.now();
  for (const [k, arr] of rateBuckets.entries()) {
    if (!arr.length || now - arr[arr.length - 1] > 24 * 60 * 60 * 1000) {
      rateBuckets.delete(k);
    }
  }
}, 30 * 60 * 1000).unref();

function safeCompareStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const keyBuf = Buffer.from(key, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function signHmacToken(payloadObj, secret) {
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyHmacToken(token, secret) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || typeof data.exp !== 'number' || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function signToken(uid) {
  return signHmacToken({ uid, role: 'user', exp: Date.now() + 30 * 24 * 60 * 60 * 1000 }, AUTH_SECRET);
}

function verifyToken(token) {
  const data = verifyHmacToken(token, AUTH_SECRET);
  if (!data || !data.uid || data.role === 'admin') return null;
  return data;
}

function signAdminToken(adminName) {
  return signHmacToken({ sub: adminName, role: 'admin', exp: Date.now() + 12 * 60 * 60 * 1000 }, ADMIN_SECRET);
}

function verifyAdminToken(token) {
  const data = verifyHmacToken(token, ADMIN_SECRET);
  if (!data || data.role !== 'admin' || !data.sub) return null;
  return data;
}

function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const verified = verifyAdminToken(token);
  if (!verified) {
    return res.status(401).json({ code: 'ADMIN_UNAUTHORIZED' });
  }
  req.adminUser = verified.sub;
  next();
}

function normalizeUsername(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(trimmed)) return null;
  return { display: trimmed, lower: trimmed.toLowerCase() };
}

function normalizePhone(raw) {
  if (typeof raw !== 'string') return '';
  const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  let s = raw
    .trim()
    .replace(/[۰-۹]/g, (d) => persianDigits.indexOf(d))
    .replace(/[٠-٩]/g, (d) => arabicDigits.indexOf(d))
    .replace(/[\s\-().]/g, '');

  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (/^07\d{8}$/.test(s)) return '+93' + s.slice(1);
  if (/^7\d{8}$/.test(s)) return '+93' + s;
  if (/^\+9307\d{8}$/.test(s)) return '+93' + s.slice(4);
  if (/^\+937\d{8}$/.test(s)) return s;
  if (/^\+[1-9]\d{7,14}$/.test(s)) return s;
  return '';
}

function isDbReady() {
  return mongoose.connection.readyState === 1;
}

// ==================== SANITIZERS & HELPERS ====================
function sanitizeText(str, maxLen = 500) {
  if (typeof str !== 'string') return '';
  return str.trim().slice(0, maxLen);
}

function sanitizeUid(str, fallback) {
  if (typeof str !== 'string') return fallback;
  const cleaned = str.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
  return cleaned.length >= 6 ? cleaned : fallback;
}

function clampInt(val, min, max, fallback) {
  const n = parseInt(val, 10);
  if (isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeGifts(raw) {
  const base = { flower: 0, coffee: 0, gem: 0, star: 0, crown: 0 };
  if (!raw || typeof raw !== 'object') return base;
  base.flower = clampInt(raw.flower, 0, 99999, 0);
  base.coffee = clampInt(raw.coffee, 0, 99999, 0);
  base.gem = clampInt(raw.gem, 0, 99999, 0);
  base.star = clampInt(raw.star, 0, 99999, 0);
  base.crown = clampInt(raw.crown, 0, 99999, 0);
  return base;
}

function sanitizeWalletInventory(raw) {
  const base = { flower: 3, coffee: 3, gem: 1, star: 2, crown: 1 };
  if (!raw || typeof raw !== 'object') return base;
  base.flower = clampInt(raw.flower, 0, 9999, 3);
  base.coffee = clampInt(raw.coffee, 0, 9999, 3);
  base.gem = clampInt(raw.gem, 0, 9999, 1);
  base.star = clampInt(raw.star, 0, 9999, 2);
  base.crown = clampInt(raw.crown, 0, 9999, 1);
  return base;
}

const VALID_BANNER_PRESETS = new Set(['classic', 'sunset', 'aurora', 'ocean', 'emerald', 'midnight', 'gold']);
const VALID_PROFILE_THEMES = new Set(['classic', 'violet', 'ocean', 'emerald', 'amber', 'crimson']);
const VALID_AVATAR_FRAMES = new Set(['none', 'rose', 'ocean', 'violet', 'emerald', 'gold', 'prism']);

function isAvatarFrameUnlocked(frameId, profileObj) {
  if (!frameId || frameId === 'none' || frameId === 'rose' || frameId === 'ocean') return true;
  const lvl = (profileObj && profileObj.gamification && profileObj.gamification.level) || 1;
  const badges = (profileObj && profileObj.gamification && profileObj.gamification.badges) || [];
  const verified = Boolean(profileObj && profileObj.isVerified);

  if (frameId === 'violet') return lvl >= 2;
  if (frameId === 'emerald') return lvl >= 3;
  if (frameId === 'gold') return lvl >= 5 || verified;
  if (frameId === 'prism') return lvl >= 7 || badges.indexOf('dedicated') !== -1;
  return false;
}

function sanitizeProfileFields(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const safeTags = Array.isArray(raw.tags)
    ? raw.tags.filter((t) => typeof t === 'string').slice(0, 8).map((t) => sanitizeText(t, 30))
    : [];

  let safeAvatar = '';
  if (typeof raw.avatar === 'string' && raw.avatar.startsWith('data:image/') && raw.avatar.length < 350000) {
    safeAvatar = raw.avatar;
  }

  let safeBanner = '';
  if (typeof raw.banner === 'string' && raw.banner.startsWith('data:image/') && raw.banner.length < 480000) {
    safeBanner = raw.banner;
  }

  const bannerPreset = VALID_BANNER_PRESETS.has(raw.bannerPreset) ? raw.bannerPreset : 'classic';
  const profileTheme = VALID_PROFILE_THEMES.has(raw.profileTheme) ? raw.profileTheme : 'classic';
  const avatarFrame = VALID_AVATAR_FRAMES.has(raw.avatarFrame) ? raw.avatarFrame : 'none';

  return {
    name: sanitizeText(raw.name, 40) || 'Anonymous',
    age: clampInt(raw.age, 18, 99, 20),
    province: sanitizeText(raw.province, 40) || 'kabul',
    job: sanitizeText(raw.job, 40) || 'other',
    mood: sanitizeText(raw.mood, 40) || 'chatting',
    customStatus: sanitizeText(raw.customStatus, 60),
    bio: sanitizeText(raw.bio, 250),
    tags: safeTags,
    avatar: safeAvatar,
    banner: safeBanner,
    bannerPreset,
    profileTheme,
    avatarFrame
  };
}

const LEVEL_THRESHOLDS = [0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200];

const DAILY_STREAK_REWARDS = [
  { day: 1, gifts: { flower: 2 }, xp: 20 },
  { day: 2, gifts: { coffee: 2 }, xp: 25 },
  { day: 3, gifts: { flower: 2, coffee: 2 }, xp: 30 },
  { day: 4, gifts: { star: 2 }, xp: 40 },
  { day: 5, gifts: { star: 2, coffee: 2 }, xp: 50 },
  { day: 6, gifts: { gem: 1, star: 2 }, xp: 75 },
  { day: 7, gifts: { crown: 1, gem: 1 }, xp: 120 }
];

function computeGamification(doc) {
  if (!doc) {
    return { xp: 0, level: 1, currentLevelXp: 0, nextLevelXp: 100, progressPct: 0, badges: [] };
  }

  const g = doc.receivedGifts || {};
  const totalReceivedGifts =
    (g.flower || 0) + (g.coffee || 0) + (g.gem || 0) + (g.star || 0) + (g.crown || 0);
  const postsCount = Array.isArray(doc.posts) ? doc.posts.length : 0;
  const likes = doc.likes || 0;
  const sentGifts = doc.sentGiftsCount || 0;
  const bonusXp = doc.bonusXp || 0;

  const xp =
    bonusXp +
    likes * 15 +
    sentGifts * 20 +
    totalReceivedGifts * 10 +
    postsCount * 15 +
    (doc.isVerified ? 100 : 0);

  let level = 1;
  for (let i = 0; i < LEVEL_THRESHOLDS.length; i++) {
    if (xp >= LEVEL_THRESHOLDS[i]) level = i + 1;
  }

  const currentLevelXp = LEVEL_THRESHOLDS[level - 1] || 0;
  const nextLevelXp = level < LEVEL_THRESHOLDS.length ? LEVEL_THRESHOLDS[level] : currentLevelXp;
  const progressPct =
    level >= LEVEL_THRESHOLDS.length
      ? 100
      : Math.min(100, Math.max(0, Math.round(((xp - currentLevelXp) / Math.max(1, nextLevelXp - currentLevelXp)) * 100)));

  const maxStreak = Math.max(
    (doc.wallet && doc.wallet.maxStreak) || 0,
    (doc.wallet && doc.wallet.streak) || 0
  );

  const badges = [];
  if (likes >= 10) badges.push('friendly');
  if (sentGifts >= 3) badges.push('generous');
  if (Boolean(doc.isVerified) && (doc.reportCount || 0) === 0) badges.push('trusted');
  if (postsCount >= 3) badges.push('storyteller');
  if (maxStreak >= 7) badges.push('dedicated');
  if (totalReceivedGifts >= 10) badges.push('beloved');

  return { xp, level, currentLevelXp, nextLevelXp, progressPct, badges };
}

function toPublicProfile(doc) {
  if (!doc) return null;
  return {
    uid: doc.uid,
    username: doc.username || '',
    profileCompleted: Boolean(doc.profileCompleted),
    isVerified: Boolean(doc.isVerified),
    verificationStatus: doc.verificationStatus || (doc.isVerified ? 'verified' : 'none'),
    name: doc.name || doc.username || 'User',
    age: doc.age || 20,
    province: doc.province || 'kabul',
    job: doc.job || 'other',
    mood: doc.mood || 'chatting',
    allowCalls: doc.allowCalls !== false,
    customStatus: doc.customStatus || '',
    bio: doc.bio || '',
    tags: Array.isArray(doc.tags) ? doc.tags : [],
    avatar: doc.avatar || '',
    banner: doc.banner || '',
    bannerPreset: doc.bannerPreset || 'classic',
    profileTheme: doc.profileTheme || 'classic',
    avatarFrame: doc.avatarFrame || 'none',
    likes: doc.likes || 0,
    receivedGifts: sanitizeGifts(doc.receivedGifts),
    gamification: computeGamification(doc),
    posts: Array.isArray(doc.posts)
      ? doc.posts.map((p) => ({
          id: p.id,
          text: p.text || '',
          image: p.image || '',
          likes: p.likes || 0,
          createdAt: p.createdAt || Date.now()
        }))
      : []
  };
}

function sanitizeFilters(data) {
  const minAge = clampInt(data && data.minAge, 18, 99, 18);
  let maxAge = clampInt(data && data.maxAge, 18, 99, 99);
  if (maxAge < minAge) maxAge = minAge;

  return {
    provinceFilter: data && typeof data.provinceFilter === 'string' ? sanitizeText(data.provinceFilter, 40) : 'all',
    jobFilter: data && typeof data.jobFilter === 'string' ? sanitizeText(data.jobFilter, 40) : 'all',
    tagFilter: data && typeof data.tagFilter === 'string' ? sanitizeText(data.tagFilter, 40) : 'all',
    minAge,
    maxAge
  };
}

async function pushNotification(targetUid, { type, fromName = '', meta = '' }) {
  if (!targetUid || !isDbReady()) return null;
  const item = {
    id: 'n_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    type: sanitizeText(String(type), 30),
    fromName: sanitizeText(String(fromName), 40),
    meta: sanitizeText(String(meta), 60),
    read: false,
    createdAt: Date.now()
  };

  try {
    await User.updateOne(
      { uid: targetUid },
      { $push: { notifications: { $each: [item], $position: 0, $slice: 30 } } }
    );
    emitToUid(targetUid, 'new_notification', { notification: item });
    return item;
  } catch (err) {
    console.error('pushNotification error:', err.message);
    return null;
  }
}

// ==================== USER AUTH HTTP ROUTES ====================
app.post('/api/auth/signup', async (req, res) => {
  if (!isDbReady()) return res.status(503).json({ code: 'DB_UNAVAILABLE' });

  const ip = req.ip || 'unknown';
  if (!peekRateLimit(`signup_try:${ip}`, 15, 15 * 60 * 1000)) {
    return res.status(429).json({ code: 'RATE_LIMITED' });
  }
  recordRateHit(`signup_try:${ip}`, 15 * 60 * 1000);

  if (!peekRateLimit(`signup_ok:${ip}`, 3, 24 * 60 * 60 * 1000)) {
    return res.status(429).json({ code: 'SIGNUP_LIMIT_REACHED' });
  }

  const { username, phone, password } = req.body || {};
  const cleanUser = normalizeUsername(username);
  if (!cleanUser) return res.status(400).json({ code: 'INVALID_USERNAME' });

  const cleanPhone = normalizePhone(phone);
  if (!cleanPhone) return res.status(400).json({ code: 'INVALID_PHONE' });

  if (typeof password !== 'string' || password.length < 6 || password.length > 72) {
    return res.status(400).json({ code: 'INVALID_PASSWORD' });
  }

  try {
    const existingUsername = await User.findOne({ usernameLower: cleanUser.lower }).select('_id').lean();
    if (existingUsername) return res.status(409).json({ code: 'USERNAME_TAKEN' });

    const existingPhone = await User.findOne({ phone: cleanPhone }).select('_id isBanned').lean();
    if (existingPhone) {
      return res.status(existingPhone.isBanned ? 403 : 409).json({
        code: existingPhone.isBanned ? 'ACCOUNT_BANNED' : 'PHONE_TAKEN'
      });
    }

    const uid = 'u_' + Date.now().toString(36) + '_' + crypto.randomBytes(5).toString('hex');
    const created = await User.create({
      uid,
      username: cleanUser.display,
      usernameLower: cleanUser.lower,
      phone: cleanPhone,
      passwordHash: hashPassword(password),
      profileCompleted: false,
      name: cleanUser.display,
      age: 20,
      province: 'kabul',
      job: 'other',
      mood: 'chatting',
      wallet: {
        inventory: { flower: 3, coffee: 3, gem: 1, star: 2, crown: 1 },
        lastDailyClaim: 0
      }
    });

    recordRateHit(`signup_ok:${ip}`, 24 * 60 * 60 * 1000);
    const token = signToken(uid);
    return res.status(201).json({
      token,
      user: toPublicProfile(created.toObject())
    });
  } catch (err) {
    if (err && err.code === 11000) return res.status(409).json({ code: 'ACCOUNT_EXISTS' });
    console.error('Signup error:', err.message);
    return res.status(500).json({ code: 'SERVER_ERROR' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  if (!isDbReady()) return res.status(503).json({ code: 'DB_UNAVAILABLE' });

  const ip = req.ip || 'unknown';
  if (!peekRateLimit(`login:${ip}`, 10, 15 * 60 * 1000)) {
    return res.status(429).json({ code: 'RATE_LIMITED' });
  }
  recordRateHit(`login:${ip}`, 15 * 60 * 1000);

  const { identifier, password } = req.body || {};
  if (typeof identifier !== 'string' || typeof password !== 'string' || !identifier.trim() || !password) {
    return res.status(400).json({ code: 'INVALID_CREDENTIALS' });
  }

  try {
    const cleanPhone = normalizePhone(identifier);
    const cleanUser = normalizeUsername(identifier);

    let doc = null;
    if (cleanPhone) doc = await User.findOne({ phone: cleanPhone }).lean();
    else if (cleanUser) doc = await User.findOne({ usernameLower: cleanUser.lower }).lean();

    if (!doc || !doc.passwordHash || !verifyPassword(password, doc.passwordHash)) {
      return res.status(401).json({ code: 'INVALID_CREDENTIALS' });
    }

    if (doc.isBanned) {
      return res.status(403).json({ code: 'ACCOUNT_BANNED', reason: doc.banReason || '' });
    }

    await User.updateOne({ uid: doc.uid }, { $set: { lastSeen: new Date() } });

    const token = signToken(doc.uid);
    return res.json({
      token,
      user: toPublicProfile(doc)
    });
  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(500).json({ code: 'SERVER_ERROR' });
  }
});

app.get('/api/auth/me', async (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const verified = verifyToken(token);
  if (!verified) return res.status(401).json({ code: 'UNAUTHORIZED' });
  if (!isDbReady()) return res.status(503).json({ code: 'DB_UNAVAILABLE' });

  try {
    const doc = await User.findOne({ uid: verified.uid }).lean();
    if (!doc) return res.status(401).json({ code: 'UNAUTHORIZED' });
    if (doc.isBanned) return res.status(403).json({ code: 'ACCOUNT_BANNED', reason: doc.banReason || '' });
    return res.json({ user: toPublicProfile(doc) });
  } catch {
    return res.status(500).json({ code: 'SERVER_ERROR' });
  }
});

// ==================== ADMIN MODERATION HTTP ROUTES ====================
app.post('/api/admin/login', (req, res) => {
  if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
    return res.status(503).json({ code: 'ADMIN_NOT_CONFIGURED' });
  }

  const ip = req.ip || 'unknown';
  if (!peekRateLimit(`admin_login:${ip}`, 6, 15 * 60 * 1000)) {
    return res.status(429).json({ code: 'RATE_LIMITED' });
  }
  recordRateHit(`admin_login:${ip}`, 15 * 60 * 1000);

  const { username, password } = req.body || {};
  const okUser = safeCompareStrings(String(username || '').trim(), ADMIN_USERNAME);
  const okPass = safeCompareStrings(String(password || ''), ADMIN_PASSWORD);

  if (!okUser || !okPass) {
    return res.status(401).json({ code: 'INVALID_ADMIN_CREDENTIALS' });
  }

  const token = signAdminToken(ADMIN_USERNAME);
  return res.json({ token, admin: ADMIN_USERNAME });
});

app.get('/api/admin/stats', requireAdmin, async (req, res) => {
  try {
    const [totalUsers, bannedUsers, pendingReports, totalReports, pendingVerifications, verifiedUsers] = isDbReady()
      ? await Promise.all([
          User.countDocuments({}),
          User.countDocuments({ isBanned: true }),
          Report.countDocuments({ status: 'pending' }),
          Report.countDocuments({}),
          User.countDocuments({ verificationStatus: 'pending', isBanned: { $ne: true } }),
          User.countDocuments({ isVerified: true })
        ])
      : [0, 0, 0, 0, 0, 0];

    return res.json({
      dbReady: isDbReady(),
      online: getOnlineUserCount(),
      queue: queue.length,
      totalUsers,
      bannedUsers,
      pendingReports,
      totalReports,
      pendingVerifications,
      verifiedUsers,
      admin: req.adminUser
    });
  } catch (err) {
    return res.status(500).json({ code: 'SERVER_ERROR' });
  }
});

app.get('/api/admin/reports', requireAdmin, async (req, res) => {
  if (!isDbReady()) return res.status(503).json({ code: 'DB_UNAVAILABLE' });

  const status = typeof req.query.status === 'string' ? req.query.status : 'pending';
  const reason = typeof req.query.reason === 'string' ? req.query.reason : 'all';
  const page = clampInt(req.query.page, 1, 500, 1);
  const limit = 15;

  const query = {};
  if (['pending', 'action_taken', 'dismissed'].includes(status)) {
    query.status = status;
  }
  if (reason && reason !== 'all') {
    query.reason = sanitizeText(reason, 40);
  }

  try {
    const [reports, total] = await Promise.all([
      Report.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Report.countDocuments(query)
    ]);

    const uids = new Set();
    reports.forEach((r) => {
      if (r.reporterUid) uids.add(r.reporterUid);
      if (r.reportedUid) uids.add(r.reportedUid);
    });

    const userDocs = await User.find({ uid: { $in: Array.from(uids) } })
      .select('uid username phone name age province job bio avatar posts likes reportCount isBanned banReason isVerified verificationStatus verificationNote lastSeen')
      .lean();

    const userMap = new Map();
    userDocs.forEach((u) => {
      userMap.set(u.uid, {
        ...u,
        online: isUserOnline(u.uid)
      });
    });

    const enriched = reports.map((r) => ({
      ...r,
      reporter: userMap.get(r.reporterUid) || { uid: r.reporterUid, name: 'Unknown', missing: true },
      reported: userMap.get(r.reportedUid) || { uid: r.reportedUid, name: 'Unknown', missing: true }
    }));

    return res.json({
      reports: enriched,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  } catch (err) {
    console.error('Admin reports error:', err.message);
    return res.status(500).json({ code: 'SERVER_ERROR' });
  }
});

app.patch('/api/admin/reports/:id', requireAdmin, async (req, res) => {
  if (!isDbReady()) return res.status(503).json({ code: 'DB_UNAVAILABLE' });
  const id = req.params.id;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ code: 'INVALID_ID' });
  }

  const { status, adminNote } = req.body || {};
  const updates = {
    reviewedBy: req.adminUser,
    reviewedAt: new Date()
  };
  if (['pending', 'action_taken', 'dismissed'].includes(status)) {
    updates.status = status;
  }
  if (typeof adminNote === 'string') {
    updates.adminNote = sanitizeText(adminNote, 500);
  }

  try {
    const updated = await Report.findByIdAndUpdate(
      id,
      { $set: updates },
      { returnDocument: 'after' }
    ).lean();
    if (!updated) return res.status(404).json({ code: 'NOT_FOUND' });
    return res.json({ report: updated });
  } catch (err) {
    return res.status(500).json({ code: 'SERVER_ERROR' });
  }
});

app.get('/api/admin/users', requireAdmin, async (req, res) => {
  if (!isDbReady()) return res.status(503).json({ code: 'DB_UNAVAILABLE' });

  const q = sanitizeText(String(req.query.q || ''), 60);
  const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
  const page = clampInt(req.query.page, 1, 500, 1);
  const limit = 20;

  const query = {};
  if (filter === 'banned') query.isBanned = true;
  else if (filter === 'reported') query.reportCount = { $gte: 1 };
  else if (filter === 'verify_pending') {
    query.verificationStatus = 'pending';
    query.isBanned = { $ne: true };
  } else if (filter === 'verified') {
    query.isVerified = true;
  }

  if (q) {
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    query.$or = [
      { username: regex },
      { name: regex },
      { phone: regex },
      { uid: regex }
    ];
  }

  const sortOrder = filter === 'reported' ? { reportCount: -1, lastSeen: -1 } : { createdAt: -1 };

  try {
    const [docs, total] = await Promise.all([
      User.find(query)
        .select('-passwordHash -wallet -notifications')
        .sort(sortOrder)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(query)
    ]);

    const list = docs.map((d) => ({
      ...d,
      online: isUserOnline(d.uid)
    }));

    return res.json({
      users: list,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  } catch (err) {
    console.error('Admin users error:', err.message);
    return res.status(500).json({ code: 'SERVER_ERROR' });
  }
});

app.post('/api/admin/users/:uid/ban', requireAdmin, async (req, res) => {
  if (!isDbReady()) return res.status(503).json({ code: 'DB_UNAVAILABLE' });
  const targetUid = sanitizeUid(req.params.uid, '');
  if (!targetUid) return res.status(400).json({ code: 'INVALID_UID' });

  const banReason = sanitizeText(String((req.body && req.body.reason) || 'Violation of community rules'), 300);

  try {
    const updated = await User.findOneAndUpdate(
      { uid: targetUid },
      { $set: { isBanned: true, banReason, bannedAt: new Date() } },
      { returnDocument: 'after' }
    ).select('-passwordHash').lean();

    if (!updated) return res.status(404).json({ code: 'USER_NOT_FOUND' });

    await Report.updateMany(
      { reportedUid: targetUid, status: 'pending' },
      {
        $set: {
          status: 'action_taken',
          reviewedBy: req.adminUser,
          reviewedAt: new Date(),
          adminNote: `User banned: ${banReason}`
        }
      }
    );

    // Kick ALL active sockets for this user
    const session = sessions.get(targetUid);
    if (session) {
      removeFromQueue(targetUid);
      disconnectPair(targetUid, 'blocked');
      emitToUid(targetUid, 'account_banned', { reason: banReason });
      for (const sid of Array.from(session.sockets)) {
        const sock = io.sockets.sockets.get(sid);
        if (sock) setTimeout(() => sock.disconnect(true), 150);
      }
    }

    return res.json({ user: updated });
  } catch (err) {
    console.error('Admin ban error:', err.message);
    return res.status(500).json({ code: 'SERVER_ERROR' });
  }
});

app.post('/api/admin/users/:uid/unban', requireAdmin, async (req, res) => {
  if (!isDbReady()) return res.status(503).json({ code: 'DB_UNAVAILABLE' });
  const targetUid = sanitizeUid(req.params.uid, '');
  if (!targetUid) return res.status(400).json({ code: 'INVALID_UID' });

  try {
    const updated = await User.findOneAndUpdate(
      { uid: targetUid },
      { $set: { isBanned: false, banReason: '', bannedAt: null } },
      { returnDocument: 'after' }
    ).select('-passwordHash').lean();

    if (!updated) return res.status(404).json({ code: 'USER_NOT_FOUND' });
    return res.json({ user: updated });
  } catch (err) {
    return res.status(500).json({ code: 'SERVER_ERROR' });
  }
});

app.post('/api/admin/users/:uid/sanitize', requireAdmin, async (req, res) => {
  if (!isDbReady()) return res.status(503).json({ code: 'DB_UNAVAILABLE' });
  const targetUid = sanitizeUid(req.params.uid, '');
  if (!targetUid) return res.status(400).json({ code: 'INVALID_UID' });

  const { clearAvatar, clearBio, deletePostId } = req.body || {};

  try {
    const updateOps = {};
    if (clearBanner) updateOps.$set = { ...(updateOps.$set || {}), banner: '' };
    if (clearAvatar) updateOps.$set = { ...(updateOps.$set || {}), avatar: '' };
    if (clearBio) updateOps.$set = { ...(updateOps.$set || {}), bio: '' };
    if (deletePostId) updateOps.$pull = { posts: { id: sanitizeText(String(deletePostId), 50) } };

    if (!updateOps.$set && !updateOps.$pull) {
      return res.status(400).json({ code: 'NO_ACTION' });
    }

    const doc = await User.findOneAndUpdate(
      { uid: targetUid },
      updateOps,
      { returnDocument: 'after' }
    ).select('-passwordHash').lean();

    if (!doc) return res.status(404).json({ code: 'USER_NOT_FOUND' });

    const session = sessions.get(targetUid);
    if (session && session.sockets.size > 0) {
      session.profile = toPublicProfile(doc);
      emitToUid(targetUid, 'profile_updated', { profile: session.profile });
    }

    return res.json({ user: doc });
  } catch (err) {
    return res.status(500).json({ code: 'SERVER_ERROR' });
  }
});

app.post('/api/admin/users/:uid/verify', requireAdmin, async (req, res) => {
  if (!isDbReady()) return res.status(503).json({ code: 'DB_UNAVAILABLE' });
  const targetUid = sanitizeUid(req.params.uid, '');
  if (!targetUid) return res.status(400).json({ code: 'INVALID_UID' });

  const action = req.body && req.body.action;
  let updates = null;
  if (action === 'approve') {
    updates = {
      isVerified: true,
      verificationStatus: 'verified',
      verifiedAt: new Date(),
      verificationDocFront: '',
      verificationDocBack: '',
      verificationSelfie: ''
    };
  } else if (action === 'reject') {
    updates = {
      isVerified: false,
      verificationStatus: 'rejected',
      verifiedAt: null,
      verificationDocFront: '',
      verificationDocBack: '',
      verificationSelfie: ''
    };
  } else if (action === 'revoke') {
    updates = {
      isVerified: false,
      verificationStatus: 'none',
      verifiedAt: null,
      verificationDocFront: '',
      verificationDocBack: '',
      verificationSelfie: ''
    };
  } else {
    return res.status(400).json({ code: 'INVALID_ACTION' });
  }

  try {
    const doc = await User.findOneAndUpdate(
      { uid: targetUid },
      { $set: updates },
      { returnDocument: 'after' }
    ).select('-passwordHash').lean();

    if (!doc) return res.status(404).json({ code: 'USER_NOT_FOUND' });

    if (action === 'approve') {
      await pushNotification(targetUid, { type: 'verify_approved' });
    } else if (action === 'reject') {
      await pushNotification(targetUid, { type: 'verify_rejected' });
    }

    const session = sessions.get(targetUid);
    if (session && session.sockets.size > 0) {
      session.profile = toPublicProfile(doc);
      emitToUid(targetUid, 'profile_updated', {
        profile: session.profile,
        verifiedNow: action === 'approve'
      });
    }

    return res.json({ user: doc });
  } catch (err) {
    return res.status(500).json({ code: 'SERVER_ERROR' });
  }
});

// ==================== SPA & HEALTH ROUTES ====================
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    db: isDbReady() ? 'connected' : 'disconnected',
    online: getOnlineUserCount(),
    queue: queue.length
  });
});

app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'auth.html'));
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ==================== MATCHING & SESSION HELPERS ====================
function removeFromQueue(uid) {
  const idx = queue.indexOf(uid);
  if (idx !== -1) queue.splice(idx, 1);
  const user = sessions.get(uid);
  if (user) user.inQueue = false;
}

function broadcastOnlineCount() {
  io.emit('online_count', getOnlineUserCount());
}

function disconnectPair(uid, reason = 'left', exceptSocketId = null) {
  const user = sessions.get(uid);
  if (!user || !user.partnerUid) return;

  const partnerUid = user.partnerUid;
  const partner = sessions.get(partnerUid);
  activeChatBuffers.delete(getPairKey(uid, partnerUid));

  user.lastPartnerUid = partnerUid;
  user.partnerUid = null;
  user.isDirectChat = false;
  user.likedInCurrentChat = false;
  user.likedPostIds.clear();
  user.recentMessages = [];
  user.chatMessages = [];
  user.activeGame = null;
  user.activeCall = null;
  user.unopenedViewOnceIds.clear();

  emitToUid(uid, 'self_chat_ended', { reason }, exceptSocketId);

  if (partner) {
    partner.lastPartnerUid = uid;
    partner.partnerUid = null;
    partner.isDirectChat = false;
    partner.likedInCurrentChat = false;
    partner.likedPostIds.clear();
    partner.recentMessages = [];
    partner.chatMessages = [];
    partner.activeGame = null;
    partner.activeCall = null;
    partner.unopenedViewOnceIds.clear();
    emitToUid(partnerUid, 'partner_disconnected', { reason });
  }
}

const activeChatBuffers = new Map(); // pairKey -> Array of { id, senderUid, type, content, timestamp }

function getPairKey(uidA, uidB) {
  return [uidA, uidB].sort().join(':');
}

async function checkIsMutual(uidA, uidB) {
  if (!uidA || !uidB || !isDbReady()) return false;
  try {
    const [userA, userB] = await Promise.all([
      User.findOne({ uid: uidA }).select('savedUids blockedUids isBanned').lean(),
      User.findOne({ uid: uidB }).select('savedUids blockedUids isBanned').lean()
    ]);
    if (!userA || !userB || userA.isBanned || userB.isBanned) return false;
    if (userA.blockedUids.includes(uidB) || userB.blockedUids.includes(uidA)) return false;
    return userA.savedUids.includes(uidB) && userB.savedUids.includes(uidA);
  } catch (err) {
    console.error('checkIsMutual error:', err.message);
    return false;
  }
}

async function persistMutualMessage(pairKey, uids, msg) {
  if (!isDbReady() || !pairKey || !msg) return;
  try {
    await Conversation.updateOne(
      { pairKey },
      {
        $setOnInsert: { uids },
        $push: {
          messages: {
            $each: [{
              id: msg.id,
              senderUid: msg.senderUid,
              type: msg.type,
              content: msg.content,
              timestamp: msg.timestamp
            }],
            $slice: -60 // Keeps the latest 60 messages to stay lightweight
          }
        },
        $set: { lastUpdated: new Date() }
      },
      { upsert: true }
    );
  } catch (err) {
    console.error('persistMutualMessage error:', err.message);
  }
}

function isBlockedBetween(userA, userB) {
  if (!userA || !userB) return true;
  if (userA.blockedUids.has(userB.uid) || userB.blockedUids.has(userA.uid)) return true;
  return false;
}

function matchesFilters(filters, targetProfile) {
  if (!filters || !targetProfile) return true;
  if (filters.provinceFilter && filters.provinceFilter !== 'all' && targetProfile.province !== filters.provinceFilter) {
    return false;
  }
  if (filters.jobFilter && filters.jobFilter !== 'all' && targetProfile.job !== filters.jobFilter) {
    return false;
  }
  if (targetProfile.age < filters.minAge || targetProfile.age > filters.maxAge) {
    return false;
  }
  if (filters.tagFilter && filters.tagFilter !== 'all') {
    if (!Array.isArray(targetProfile.tags) || !targetProfile.tags.includes(filters.tagFilter)) {
      return false;
    }
  }
  return true;
}

function canMatch(userA, userB) {
  if (!userA || !userB) return false;
  if (userA.uid === userB.uid) return false;
  if (userA.sockets.size === 0 || userB.sockets.size === 0) return false;
  if (!userA.profile || !userB.profile) return false;
  if (!userA.profile.profileCompleted || !userB.profile.profileCompleted) return false;
  if (userA.partnerUid || userB.partnerUid) return false;
  if (isBlockedBetween(userA, userB)) return false;

  return matchesFilters(userA.filters, userB.profile) && matchesFilters(userB.filters, userA.profile);
}

async function startPairChat(userA, userB, isDirect = false) {
  removeFromQueue(userA.uid);
  removeFromQueue(userB.uid);

  userA.partnerUid = userB.uid;
  userA.isDirectChat = isDirect;
  userA.likedInCurrentChat = false;
  userA.likedPostIds.clear();
  userA.recentMessages = [];
  userA.chatMessages = [];
  userA.activeGame = null;
  userA.activeCall = null;
  userA.unopenedViewOnceIds.clear();

  userB.partnerUid = userA.uid;
  userB.isDirectChat = isDirect;
  userB.likedInCurrentChat = false;
  userB.likedPostIds.clear();
  userB.recentMessages = [];
  userB.chatMessages = [];
  userB.activeGame = null;
  userB.activeCall = null;
  userB.unopenedViewOnceIds.clear();

  const pairKey = getPairKey(userA.uid, userB.uid);
  activeChatBuffers.set(pairKey, []);

  const isMutual = await checkIsMutual(userA.uid, userB.uid);
  let historyMessages = [];

  if (isMutual && isDbReady()) {
    try {
      const conv = await Conversation.findOne({ pairKey }).lean();
      if (conv && Array.isArray(conv.messages)) {
        historyMessages = conv.messages;
      }
    } catch (err) {
      console.error('Load chat history error:', err.message);
    }
  }

  emitToUid(userA.uid, 'match_found', {
    partner: userB.profile,
    isDirect,
    isMutual,
    historyMessages
  });

  emitToUid(userB.uid, 'match_found', {
    partner: userA.profile,
    isDirect,
    isMutual,
    historyMessages
  });
}

function attemptMatch(uid) {
  const seeker = sessions.get(uid);
  if (!seeker || !seeker.inQueue || seeker.partnerUid || seeker.sockets.size === 0) return;

  let matchedPartner = null;
  let fallbackPartner = null;

  for (let i = 0; i < queue.length; i++) {
    const candidateUid = queue[i];
    if (candidateUid === uid) continue;

    const candidate = sessions.get(candidateUid);
    if (!candidate || !candidate.inQueue || candidate.sockets.size === 0) continue;

    if (canMatch(seeker, candidate)) {
      if (seeker.lastPartnerUid !== candidate.uid && candidate.lastPartnerUid !== seeker.uid) {
        matchedPartner = candidate;
        break;
      } else if (!fallbackPartner) {
        fallbackPartner = candidate;
      }
    }
  }

  if (!matchedPartner && fallbackPartner && queue.length <= 2) {
    matchedPartner = fallbackPartner;
  }

  if (matchedPartner) {
    startPairChat(seeker, matchedPartner, false);
  }
}

async function hydrateUserSession(socket, uid) {
  const session = sessions.get(uid);
  if (!session || !isDbReady()) return;

  try {
    const doc = await User.findOneAndUpdate(
      { uid },
      { $set: { lastSeen: new Date() } },
      { returnDocument: 'after' }
    ).lean();

    if (!doc) {
      socket.emit('auth_invalid');
      return;
    }

    if (doc.isBanned) {
      socket.emit('account_banned', { reason: doc.banReason || '' });
      setTimeout(() => socket.disconnect(true), 150);
      return;
    }

    session.profile = toPublicProfile(doc);
    session.blockedUids = new Set(Array.isArray(doc.blockedUids) ? doc.blockedUids : []);

    let savedContacts = [];
    if (Array.isArray(doc.savedUids) && doc.savedUids.length > 0) {
      const contactDocs = await User.find({
        uid: { $in: doc.savedUids.slice(0, 100) },
        blockedUids: { $ne: uid },
        isBanned: { $ne: true }
      })
        .select('uid username profileCompleted isVerified allowCalls banner bannerPreset profileTheme avatarFrame customStatus name age province job mood bio tags avatar likes receivedGifts posts reportCount sentGiftsCount bonusXp wallet.streak wallet.maxStreak')
        .lean();

      savedContacts = contactDocs
        .filter((c) => !session.blockedUids.has(c.uid))
        .map((c) => toPublicProfile(c));
    }

    socket.emit('profile_synced', {
      rtcIceServers: getRtcIceServers(),
      notifications: Array.isArray(doc.notifications) ? doc.notifications : [],
      profile: session.profile,
      wallet: {
        inventory: sanitizeWalletInventory(doc.wallet && doc.wallet.inventory),
        lastDailyClaim: (doc.wallet && doc.wallet.lastDailyClaim) || 0,
        streak: (doc.wallet && doc.wallet.streak) || 0,
        maxStreak: (doc.wallet && doc.wallet.maxStreak) || 0
      },
      savedContacts,
      blockedUids: Array.from(session.blockedUids)
    });

    // Sync active search or live chatroom onto this newly opened device
    if (session.inQueue) {
      socket.emit('searching');
} else if (session.partnerUid) {
      const partner = sessions.get(session.partnerUid);
      if (partner && partner.profile) {
        const pairKey = getPairKey(uid, session.partnerUid);
        const isMutual = await checkIsMutual(uid, session.partnerUid);
        let historyMessages = [];
        if (isMutual) {
          try {
            const conv = await Conversation.findOne({ pairKey }).lean();
            if (conv && Array.isArray(conv.messages)) {
              historyMessages = conv.messages;
            }
          } catch (err) {
            console.error('Resume chat history error:', err.message);
          }
        }

        socket.emit('chat_resumed', {
          partner: partner.profile,
          isDirect: Boolean(session.isDirectChat),
          isMutual,
          historyMessages,
          likedInCurrentChat: Boolean(session.likedInCurrentChat),
          likedPostIds: Array.from(session.likedPostIds),
          messages: session.chatMessages.map((m) => ({
            id: m.id,
            sender: m.senderUid === uid ? 'me' : 'partner',
            type: m.type,
            content: m.deleted || (m.viewOnce && m.viewOnceOpened) ? '' : m.content,
            viewOnce: Boolean(m.viewOnce),
            viewOnceOpened: Boolean(m.viewOnceOpened),
            duration: m.duration || 0,
            replyTo: m.replyTo
              ? {
                  id: m.replyTo.id,
                  sender: m.replyTo.senderUid === uid ? 'me' : 'partner',
                  preview: m.replyTo.preview,
                  type: m.replyTo.type
                }
              : null,
            timestamp: m.timestamp,
            edited: Boolean(m.edited),
            deleted: Boolean(m.deleted),
            seen: Boolean(m.seen),
            reaction: m.reaction || ''
          })),
          activeGame: session.activeGame
            ? buildGamePayload(session.activeGame, uid, session.partnerUid)
            : null
        });
      }
    }
    const userGroups = await Group.find({ memberUids: uid })
      .sort({ lastActivity: -1 })
      .limit(20)
      .lean();
    const enrichedGroups = await Promise.all(userGroups.map((g) => buildGroupPayload(g)));
    socket.emit('groups_synced', { groups: enrichedGroups.filter(Boolean) });
  } catch (err) {
    console.error('hydrateUserSession DB error:', err.message);
  }
}

// ==================== SOCKET AUTH MIDDLEWARE ====================
io.use((socket, next) => {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  const verified = verifyToken(token);
  if (!verified) {
    return next(new Error('UNAUTHORIZED'));
  }
  socket.authUid = verified.uid;
  next();
});

// ==================== MINI-GAME HELPERS ====================
const TTT_WIN_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6]
];
const WYR_TOTAL = 16;

function buildGamePayload(game, viewerUid, partnerUid) {
  if (!game) return null;
  if (game.type === 'rps') {
    const done = game.status === 'done';
    return {
      id: game.id,
      type: 'rps',
      round: game.round,
      status: game.status,
      myMove: game.moves[viewerUid] || '',
      partnerMoved: Boolean(game.moves[partnerUid]),
      partnerMove: done ? (game.moves[partnerUid] || '') : '',
      winnerUid: game.winnerUid,
      myScore: game.scores[viewerUid] || 0,
      partnerScore: game.scores[partnerUid] || 0
    };
  }
  if (game.type === 'ttt') {
    return {
      id: game.id,
      type: 'ttt',
      status: game.status,
      board: game.board,
      myMark: viewerUid === game.xUid ? 'X' : 'O',
      isMyTurn: game.status === 'playing' && game.turnUid === viewerUid,
      winLine: game.winLine,
      winnerUid: game.winnerUid
    };
  }
  if (game.type === 'wyr') {
    const done = game.status === 'done';
    return {
      id: game.id,
      type: 'wyr',
      qIndex: game.qIndex,
      status: game.status,
      myVote: game.votes[viewerUid] || '',
      partnerVoted: Boolean(game.votes[partnerUid]),
      partnerVote: done ? (game.votes[partnerUid] || '') : ''
    };
  }
  return null;
}

function emitGameUpdate(userA, userB, game) {
  if (!userA || !userB || !game) return;
  emitToUid(userA.uid, 'game_update', {
    game: buildGamePayload(game, userA.uid, userB.uid)
  });
  emitToUid(userB.uid, 'game_update', {
    game: buildGamePayload(game, userB.uid, userA.uid)
  });
}

// ==================== SOCKET HANDLERS ====================
io.on('connection', (socket) => {
  const uid = socket.authUid;
  const session = getOrCreateSession(uid);
  session.sockets.add(socket.id);
  socketToUid.set(socket.id, uid);

  broadcastOnlineCount();
  hydrateUserSession(socket, uid);

  socket.on('register_profile', () => {
    hydrateUserSession(socket, uid);
  });

  socket.on('mark_notifications_read', async (data = {}) => {
    if (!isDbReady()) return;
    try {
      if (data && data.id) {
        await User.updateOne(
          { uid, 'notifications.id': sanitizeText(String(data.id), 50) },
          { $set: { 'notifications.$.read': true } }
        );
      } else {
        await User.updateOne(
          { uid },
          { $set: { 'notifications.$[].read': true } }
        );
      }
    } catch (err) {
      console.error('mark_notifications_read error:', err.message);
    }
  });

  socket.on('clear_notifications', async () => {
    if (!isDbReady()) return;
    try {
      await User.updateOne({ uid }, { $set: { notifications: [] } });
    } catch (err) {
      console.error('clear_notifications error:', err.message);
    }
  });

  socket.on('complete_onboarding', async (raw) => {
    const user = sessions.get(uid);
    if (!user || !isDbReady()) return;

    const clean = sanitizeProfileFields(raw);
    if (!clean) return;

    try {
      const doc = await User.findOneAndUpdate(
        { uid },
        {
          $set: {
            name: clean.name,
            age: clean.age,
            province: clean.province,
            job: clean.job,
            mood: 'chatting',
            bio: clean.bio,
            tags: clean.tags,
            avatar: clean.avatar,
            profileCompleted: true,
            lastSeen: new Date()
          }
        },
        { returnDocument: 'after' }
      ).lean();

      if (!doc) return;
      user.profile = toPublicProfile(doc);
      emitToUid(uid, 'profile_synced', {
        profile: user.profile,
        wallet: {
          inventory: sanitizeWalletInventory(doc.wallet && doc.wallet.inventory),
          lastDailyClaim: (doc.wallet && doc.wallet.lastDailyClaim) || 0,
          streak: (doc.wallet && doc.wallet.streak) || 0,
          maxStreak: (doc.wallet && doc.wallet.maxStreak) || 0
        }
      });
    } catch (err) {
      console.error('complete_onboarding DB error:', err.message);
    }
  });

  socket.on('update_profile', async (raw) => {
    const user = sessions.get(uid);
    if (!user || !user.profile || !raw || typeof raw !== 'object') return;

    const clean = sanitizeProfileFields({ ...user.profile, ...raw });
    if (!clean) return;

    const safeFrame = isAvatarFrameUnlocked(clean.avatarFrame, user.profile)
      ? clean.avatarFrame
      : (user.profile.avatarFrame || 'none');

    const updates = {
      name: clean.name,
      age: clean.age,
      province: clean.province,
      job: clean.job,
      mood: clean.mood,
      customStatus: clean.customStatus,
      bio: clean.bio,
      tags: clean.tags,
      avatar: clean.avatar,
      banner: clean.banner,
      bannerPreset: clean.bannerPreset,
      profileTheme: clean.profileTheme,
      avatarFrame: safeFrame,
      lastSeen: new Date()
    };

    try {
      if (isDbReady()) {
        const doc = await User.findOneAndUpdate(
          { uid },
          { $set: updates },
          { returnDocument: 'after' }
        ).lean();
        if (doc) {
          user.profile = toPublicProfile(doc);
          emitToUid(uid, 'profile_updated', { profile: user.profile });
          return;
        }
      }
      user.profile = { ...user.profile, ...updates };
      emitToUid(uid, 'profile_updated', { profile: user.profile });
    } catch (err) {
      console.error('update_profile DB error:', err.message);
    }
  });

  socket.on('request_verification', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.profile || !user.profile.profileCompleted || !isDbReady()) return;
    if (user.profile.isVerified || user.profile.verificationStatus === 'pending') return;

    const docFront = typeof data.docFront === 'string' ? data.docFront : '';
    const docBack = typeof data.docBack === 'string' ? data.docBack : '';
    const selfie = typeof data.selfie === 'string' ? data.selfie : '';

    const isValidImg = (s) => s.startsWith('data:image/') && s.length > 100 && s.length <= 320000;
    if (!isValidImg(docFront) || !isValidImg(docBack) || !isValidImg(selfie)) {
      socket.emit('verification_error', { code: 'ALL_DOCS_REQUIRED' });
      return;
    }

    const note = sanitizeText(String(data.note || ''), 250);

    try {
      const doc = await User.findOneAndUpdate(
        { uid, isVerified: { $ne: true }, verificationStatus: { $ne: 'pending' } },
        {
          $set: {
            verificationStatus: 'pending',
            verificationNote: note,
            verificationDocFront: docFront,
            verificationDocBack: docBack,
            verificationSelfie: selfie
          }
        },
        { returnDocument: 'after' }
      ).lean();

      if (!doc) return;
      user.profile = toPublicProfile(doc);
      emitToUid(uid, 'verification_requested', { profile: user.profile });
    } catch (err) {
      console.error('request_verification DB error:', err.message);
    }
  });

  socket.on('create_post', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.profile) return;
    if ((user.profile.posts || []).length >= 6) return;

    const text = sanitizeText(data.text, 280);
    let image = '';
    if (typeof data.image === 'string' && data.image.startsWith('data:image/') && data.image.length < 450000) {
      image = data.image;
    }
    if (!text && !image) return;

    const newPost = {
      id: 'p_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      text,
      image,
      likes: 0,
      createdAt: Date.now()
    };

    try {
      if (isDbReady()) {
        const doc = await User.findOneAndUpdate(
          { uid },
          { $push: { posts: { $each: [newPost], $position: 0, $slice: 6 } } },
          { returnDocument: 'after' }
        ).lean();
        if (doc) user.profile = toPublicProfile(doc);
      } else {
        user.profile.posts = [newPost, ...(user.profile.posts || [])].slice(0, 6);
      }
      emitToUid(uid, 'post_created', {
        posts: user.profile.posts,
        gamification: user.profile.gamification
      });
    } catch (err) {
      console.error('create_post DB error:', err.message);
    }
  });

  socket.on('delete_post', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.profile) return;
    const postId = sanitizeText(String(data.postId || ''), 50);
    if (!postId) return;

    try {
      if (isDbReady()) {
        const doc = await User.findOneAndUpdate(
          { uid },
          { $pull: { posts: { id: postId } } },
          { returnDocument: 'after' }
        ).lean();
        if (doc) user.profile = toPublicProfile(doc);
      } else {
        user.profile.posts = (user.profile.posts || []).filter((p) => p.id !== postId);
      }
      emitToUid(uid, 'post_deleted', {
        posts: user.profile.posts,
        gamification: user.profile.gamification
      });
    } catch (err) {
      console.error('delete_post DB error:', err.message);
    }
  });

  socket.on('claim_daily_gift', async () => {
    const user = sessions.get(uid);
    if (!user || !user.profile || !isDbReady()) return;

    try {
      const existing = await User.findOne({ uid }).select('wallet').lean();
      if (!existing) return;

      const now = Date.now();
      const dayMs = 24 * 60 * 60 * 1000;
      const lastClaim = (existing.wallet && existing.wallet.lastDailyClaim) || 0;
      const cutoff = now - dayMs;

      if (lastClaim > cutoff) {
        socket.emit('daily_gift_error', { code: 'COOLDOWN' });
        return;
      }

      const currentStreak = (existing.wallet && existing.wallet.streak) || 0;
      const missedWindow = lastClaim > 0 && (now - lastClaim) >= 2 * dayMs;
      const nextStreak = missedWindow ? 1 : (currentStreak >= 7 ? 1 : currentStreak + 1);
      const nextMaxStreak = Math.max((existing.wallet && existing.wallet.maxStreak) || 0, nextStreak);
      const reward = DAILY_STREAK_REWARDS[nextStreak - 1];

      const incOps = { bonusXp: reward.xp };
      Object.keys(reward.gifts).forEach((gKey) => {
        incOps[`wallet.inventory.${gKey}`] = reward.gifts[gKey];
      });

      const updated = await User.findOneAndUpdate(
        {
          uid,
          $or: [
            { 'wallet.lastDailyClaim': { $lte: cutoff } },
            { 'wallet.lastDailyClaim': { $exists: false } }
          ]
        },
        {
          $inc: incOps,
          $set: {
            'wallet.lastDailyClaim': now,
            'wallet.streak': nextStreak,
            'wallet.maxStreak': nextMaxStreak
          }
        },
        { returnDocument: 'after' }
      ).lean();

      if (!updated) {
        socket.emit('daily_gift_error', { code: 'COOLDOWN' });
        return;
      }

      user.profile = toPublicProfile(updated);

      emitToUid(uid, 'wallet_updated', {
        wallet: {
          inventory: sanitizeWalletInventory(updated.wallet && updated.wallet.inventory),
          lastDailyClaim: updated.wallet.lastDailyClaim,
          streak: updated.wallet.streak || 0,
          maxStreak: updated.wallet.maxStreak || 0
        },
        gamification: user.profile.gamification,
        claimed: true,
        streakDay: nextStreak,
        reward
      });
    } catch (err) {
      console.error('claim_daily_gift DB error:', err.message);
    }
  });

  socket.on('find_match', (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.profile || !user.profile.profileCompleted) {
      socket.emit('error_msg', { code: 'NO_PROFILE' });
      return;
    }

    const now = Date.now();
    if (now - user.lastSearchAt < 1500) return;
    user.lastSearchAt = now;

    if (user.partnerUid) disconnectPair(uid, 'left');
    removeFromQueue(uid);

    user.filters = sanitizeFilters(data);
    user.inQueue = true;
    queue.push(uid);

    emitToUid(uid, 'searching');
    attemptMatch(uid);
  });

  socket.on('expand_match_search', () => {
    const user = sessions.get(uid);
    if (!user || !user.profile || !user.profile.profileCompleted) return;
    if (user.partnerUid) return;

    user.filters = sanitizeFilters({});
    if (!user.inQueue) {
      user.inQueue = true;
      queue.push(uid);
    }
    attemptMatch(uid);
  });

  socket.on('cancel_search', () => {
    removeFromQueue(uid);
    emitToUid(uid, 'search_cancelled');
  });

  socket.on('send_message', (payload) => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid || !payload || typeof payload !== 'object') return;

    const now = Date.now();
    user.msgTimestamps = user.msgTimestamps.filter((ts) => now - ts < 10000);
    if (user.msgTimestamps.length >= 12) {
      socket.emit('rate_limited');
      return;
    }
    user.msgTimestamps.push(now);

    const partner = sessions.get(user.partnerUid);
    if (!partner) return;

    const allowedTypes = ['text', 'image', 'audio'];
    const type = allowedTypes.includes(payload.type) ? payload.type : 'text';
    let content = '';

    if (type === 'text') {
      content = sanitizeText(payload.content, 1500);
      if (!content) return;
    } else if (type === 'image') {
      if (typeof payload.content !== 'string' || !payload.content.startsWith('data:image/') || payload.content.length > 4500000) {
        return;
      }
      content = payload.content;
    } else if (type === 'audio') {
      if (typeof payload.content !== 'string' || !payload.content.startsWith('data:audio/') || payload.content.length > 3500000) {
        return;
      }
      content = payload.content;
    }

    let partnerReplyTo = null;
    let selfReplyTo = null;
    let storedReplyTo = null;
    if (payload.replyTo && typeof payload.replyTo === 'object') {
      const rType = allowedTypes.includes(payload.replyTo.type) ? payload.replyTo.type : 'text';
      const rId = sanitizeText(String(payload.replyTo.id || ''), 60);
      const rPrev = sanitizeText(String(payload.replyTo.preview || ''), 80);
      const isMe = payload.replyTo.sender === 'me';

      partnerReplyTo = { id: rId, sender: isMe ? 'partner' : 'me', preview: rPrev, type: rType };
      selfReplyTo = { id: rId, sender: isMe ? 'me' : 'partner', preview: rPrev, type: rType };
      storedReplyTo = { id: rId, senderUid: isMe ? uid : partner.uid, preview: rPrev, type: rType };
    }

    const msgId = sanitizeText(String(payload.id || Date.now()), 60);
    const ts = Date.now();
    const isViewOnce = type === 'image' ? Boolean(payload.viewOnce) : false;
    const dur = type === 'audio' ? clampInt(payload.duration, 0, 120, 0) : 0;

    const partnerPacket = {
      id: msgId,
      type,
      content,
      viewOnce: isViewOnce,
      duration: dur,
      replyTo: partnerReplyTo,
      timestamp: ts
    };

    const selfPacket = {
      id: msgId,
      type,
      content,
      viewOnce: isViewOnce,
      duration: dur,
      replyTo: selfReplyTo,
      timestamp: ts
    };

    if (isViewOnce) {
      partner.unopenedViewOnceIds.add(msgId);
    }

    // Store ephemeral in-memory history of this active chat (for multi-device sync, wiped when chat ends)
    const storedEntry = {
      id: msgId,
      senderUid: uid,
      type,
      content,
      viewOnce: isViewOnce,
      viewOnceOpened: false,
      duration: dur,
      replyTo: storedReplyTo,
      timestamp: ts,
      edited: false,
      deleted: false,
      seen: false,
      reaction: ''
    };
    user.chatMessages.push(storedEntry);
    if (user.chatMessages.length > 50) user.chatMessages.shift();
    partner.chatMessages.push(storedEntry);
    if (partner.chatMessages.length > 50) partner.chatMessages.shift();

    // Keep lightweight 8-line text snippet in RAM only (saved only if a Report is filed)
    const snippetEntry = {
      senderUid: uid,
      senderName: user.profile ? user.profile.name : 'User',
      text: type === 'text' ? content.slice(0, 180) : `[${type}]`,
      ts
    };
    user.recentMessages.push(snippetEntry);
    if (user.recentMessages.length > 8) user.recentMessages.shift();
    partner.recentMessages.push(snippetEntry);
    if (partner.recentMessages.length > 8) partner.recentMessages.shift();

emitToUid(partner.uid, 'receive_message', partnerPacket);
    socket.emit('message_ack', { id: msgId, timestamp: ts });
    emitToUid(uid, 'sync_self_message', selfPacket, socket.id);

    // Buffer and persist mutual chat history (View-Once photos are NEVER saved)
    if (!isViewOnce) {
      const pairKey = getPairKey(uid, partner.uid);
      const msgRecord = {
        id: msgId,
        senderUid: uid,
        type,
        content,
        timestamp: ts
      };

      let buf = activeChatBuffers.get(pairKey);
      if (!buf) {
        buf = [];
        activeChatBuffers.set(pairKey, buf);
      }
      buf.push(msgRecord);
      if (buf.length > 60) buf.shift();

      checkIsMutual(uid, partner.uid).then((isMutual) => {
        if (isMutual) {
          persistMutualMessage(pairKey, [uid, partner.uid], msgRecord);
        }
      });
    }
  });

  socket.on('message_seen', (data) => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid || !data || typeof data !== 'object') return;
    const messageId = sanitizeText(String(data.messageId || ''), 60);
    if (!messageId) return;

    const partner = sessions.get(user.partnerUid);
    if (partner) {
      const m = partner.chatMessages.find((item) => item.id === messageId);
      if (m) m.seen = true;
      emitToUid(partner.uid, 'partner_seen', { messageId });
    }
  });

  socket.on('view_once_opened', (data) => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid || !data || typeof data !== 'object') return;
    const messageId = sanitizeText(String(data.messageId || ''), 60);
    if (!messageId || !user.unopenedViewOnceIds.has(messageId)) return;

    user.unopenedViewOnceIds.delete(messageId);
    const m = user.chatMessages.find((item) => item.id === messageId);
    if (m) {
      m.viewOnceOpened = true;
      m.content = '';
    }

    emitToUid(user.partnerUid, 'partner_viewed_once', { messageId });
    emitToUid(uid, 'self_viewed_once', { messageId }, socket.id);
  });

  socket.on('delete_message', (data) => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid || !data || typeof data !== 'object') return;
    const messageId = sanitizeText(String(data.messageId || ''), 60);
    if (!messageId) return;

    const m = user.chatMessages.find((item) => item.id === messageId);
    if (m && m.senderUid === uid) {
      m.deleted = true;
      m.content = '';
    }

    emitToUid(user.partnerUid, 'message_deleted', { messageId });
    emitToUid(uid, 'message_deleted', { messageId }, socket.id);

    if (isDbReady() && user.partnerUid) {
      const delPairKey = getPairKey(uid, user.partnerUid);
      Conversation.updateOne({ pairKey: delPairKey }, { $pull: { messages: { id: messageId } } }).catch(() => {});
    }
  });

  socket.on('edit_message', (data) => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid || !data || typeof data !== 'object') return;
    const messageId = sanitizeText(String(data.messageId || ''), 60);
    const newContent = sanitizeText(data.newContent, 1500);
    if (!messageId || !newContent) return;

    const m = user.chatMessages.find((item) => item.id === messageId);
    if (m && m.senderUid === uid) {
      m.content = newContent;
      m.edited = true;
    }

    emitToUid(user.partnerUid, 'message_edited', { messageId, newContent });
    emitToUid(uid, 'message_edited', { messageId, newContent }, socket.id);

    if (isDbReady() && user.partnerUid) {
      const editPairKey = getPairKey(uid, user.partnerUid);
      Conversation.updateOne(
        { pairKey: editPairKey, 'messages.id': messageId },
        { $set: { 'messages.$.content': newContent } }
      ).catch(() => {});
    }
  });
  socket.on('typing', (data) => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid) return;
    emitToUid(user.partnerUid, 'partner_typing', { isTyping: Boolean(data && data.isTyping) });
  });

  socket.on('message_reaction', (data) => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid || !data || typeof data !== 'object') return;
    const messageId = sanitizeText(String(data.messageId || ''), 60);
    const emoji = sanitizeText(String(data.emoji || ''), 12);
    if (!messageId || !emoji) return;

    const m = user.chatMessages.find((item) => item.id === messageId);
    if (m) m.reaction = emoji;

    emitToUid(user.partnerUid, 'partner_reaction', { messageId, emoji });
    emitToUid(uid, 'partner_reaction', { messageId, emoji }, socket.id);
  });

  socket.on('start_game', (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid) return;
    const partner = sessions.get(user.partnerUid);
    if (!partner) return;

    const now = Date.now();
    if (now - user.lastGameAt < 1000) return;
    user.lastGameAt = now;

    const type = ['rps', 'ttt', 'wyr'].includes(data.type) ? data.type : 'rps';
    const gameId = 'g_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    let game = null;

    if (type === 'rps') {
      game = {
        id: gameId,
        type: 'rps',
        p1: user.uid,
        p2: partner.uid,
        round: 1,
        moves: {},
        scores: { [user.uid]: 0, [partner.uid]: 0 },
        status: 'playing',
        winnerUid: null
      };
    } else if (type === 'ttt') {
      game = {
        id: gameId,
        type: 'ttt',
        p1: user.uid,
        p2: partner.uid,
        xUid: user.uid,
        oUid: partner.uid,
        turnUid: user.uid,
        board: Array(9).fill(''),
        winLine: null,
        status: 'playing',
        winnerUid: null
      };
    } else {
      const prevQ = user.activeGame && user.activeGame.type === 'wyr' ? user.activeGame.qIndex : -1;
      let qIndex = Math.floor(Math.random() * WYR_TOTAL);
      if (qIndex === prevQ) qIndex = (qIndex + 1) % WYR_TOTAL;
      game = {
        id: gameId,
        type: 'wyr',
        p1: user.uid,
        p2: partner.uid,
        qIndex,
        votes: {},
        status: 'playing'
      };
    }

    user.activeGame = game;
    partner.activeGame = game;
    emitGameUpdate(user, partner, game);
  });

  socket.on('game_action', (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid || !user.activeGame) return;
    const partner = sessions.get(user.partnerUid);
    if (!partner) return;

    const game = user.activeGame;
    if (data.gameId !== game.id) return;

    if (game.type === 'rps') {
      if (data.action === 'pick' && game.status === 'playing') {
        if (!['rock', 'paper', 'scissors'].includes(data.value)) return;
        if (game.moves[user.uid]) return;
        game.moves[user.uid] = data.value;

        const m1 = game.moves[game.p1];
        const m2 = game.moves[game.p2];
        if (m1 && m2) {
          game.status = 'done';
          if (m1 === m2) {
            game.winnerUid = 'draw';
          } else if (
            (m1 === 'rock' && m2 === 'scissors') ||
            (m1 === 'paper' && m2 === 'rock') ||
            (m1 === 'scissors' && m2 === 'paper')
          ) {
            game.winnerUid = game.p1;
            game.scores[game.p1] = (game.scores[game.p1] || 0) + 1;
          } else {
            game.winnerUid = game.p2;
            game.scores[game.p2] = (game.scores[game.p2] || 0) + 1;
          }
        }
        emitGameUpdate(user, partner, game);
      } else if (data.action === 'rematch' && game.status === 'done') {
        game.moves = {};
        game.status = 'playing';
        game.winnerUid = null;
        game.round += 1;
        emitGameUpdate(user, partner, game);
      }
    } else if (game.type === 'ttt') {
      if (data.action === 'cell' && game.status === 'playing') {
        if (game.turnUid !== user.uid) return;
        const idx = parseInt(data.value, 10);
        if (isNaN(idx) || idx < 0 || idx > 8 || game.board[idx] !== '') return;

        const mark = user.uid === game.xUid ? 'X' : 'O';
        game.board[idx] = mark;

        let wonLine = null;
        for (let i = 0; i < TTT_WIN_LINES.length; i++) {
          const [a, b, c] = TTT_WIN_LINES[i];
          if (game.board[a] && game.board[a] === game.board[b] && game.board[a] === game.board[c]) {
            wonLine = TTT_WIN_LINES[i];
            break;
          }
        }

        if (wonLine) {
          game.status = 'done';
          game.winLine = wonLine;
          game.winnerUid = user.uid;
        } else if (game.board.every(Boolean)) {
          game.status = 'done';
          game.winnerUid = 'draw';
        } else {
          game.turnUid = partner.uid;
        }
        emitGameUpdate(user, partner, game);
      } else if (data.action === 'rematch' && game.status === 'done') {
        const prevX = game.xUid;
        game.xUid = game.oUid;
        game.oUid = prevX;
        game.turnUid = game.xUid;
        game.board = Array(9).fill('');
        game.winLine = null;
        game.winnerUid = null;
        game.status = 'playing';
        emitGameUpdate(user, partner, game);
      }
    } else if (game.type === 'wyr') {
      if (data.action === 'vote' && game.status === 'playing') {
        if (!['a', 'b'].includes(data.value)) return;
        if (game.votes[user.uid]) return;
        game.votes[user.uid] = data.value;
        if (game.votes[game.p1] && game.votes[game.p2]) {
          game.status = 'done';
        }
        emitGameUpdate(user, partner, game);
      } else if (data.action === 'rematch' && game.status === 'done') {
        game.qIndex = (game.qIndex + 1 + Math.floor(Math.random() * (WYR_TOTAL - 1))) % WYR_TOTAL;
        game.votes = {};
        game.status = 'playing';
        emitGameUpdate(user, partner, game);
      }
    }
  });

  socket.on('like_partner', async () => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid || user.likedInCurrentChat) return;

    const partner = sessions.get(user.partnerUid);
    if (!partner || !partner.profile) return;

    user.likedInCurrentChat = true;
    partner.profile.likes = (partner.profile.likes || 0) + 1;

    if (isDbReady()) {
      try {
        const doc = await User.findOneAndUpdate(
          { uid: partner.uid },
          { $inc: { likes: 1 } },
          { returnDocument: 'after' }
        ).lean();
        if (doc) partner.profile = toPublicProfile(doc);
      } catch (err) {
        console.error('like_partner DB error:', err.message);
      }
    }

    emitToUid(uid, 'like_confirmed', {
      partnerLikes: partner.profile.likes,
      partnerGamification: partner.profile.gamification
    });
    emitToUid(partner.uid, 'profile_liked', {
      totalLikes: partner.profile.likes,
      gamification: partner.profile.gamification,
      fromName: user.profile ? user.profile.name : ''
    });
    pushNotification(partner.uid, { type: 'like', fromName: user.profile ? user.profile.name : '' });
  });

  socket.on('like_partner_post', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid) return;
    const postId = sanitizeText(String(data.postId || ''), 50);
    if (!postId || user.likedPostIds.has(postId)) return;

    const partner = sessions.get(user.partnerUid);
    if (!partner || !partner.profile || !Array.isArray(partner.profile.posts)) return;

    const post = partner.profile.posts.find((p) => p.id === postId);
    if (!post) return;

    user.likedPostIds.add(postId);
    post.likes = (post.likes || 0) + 1;

    if (isDbReady()) {
      try {
        await User.updateOne(
          { uid: partner.uid, 'posts.id': postId },
          { $inc: { 'posts.$.likes': 1 } }
        );
      } catch (err) {
        console.error('like_partner_post DB error:', err.message);
      }
    }

    emitToUid(uid, 'partner_post_liked', { postId, likes: post.likes });
    emitToUid(partner.uid, 'my_post_liked', {
      postId,
      likes: post.likes,
      fromName: user.profile ? user.profile.name : ''
    });
    pushNotification(partner.uid, { type: 'post_like', fromName: user.profile ? user.profile.name : '' });
  });

  socket.on('send_gift', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid) return;

    const giftId = typeof data.giftId === 'string' ? data.giftId.trim() : '';
    if (!VALID_GIFTS.has(giftId)) return;

    const partner = sessions.get(user.partnerUid);
    if (!partner || !partner.profile) return;

    try {
      if (isDbReady()) {
        const invPath = `wallet.inventory.${giftId}`;
        const senderUpdated = await User.findOneAndUpdate(
          { uid, [invPath]: { $gte: 1 } },
          { $inc: { [invPath]: -1, sentGiftsCount: 1 } },
          { returnDocument: 'after' }
        ).lean();

        if (!senderUpdated) {
          socket.emit('gift_error', { code: 'OUT_OF_STOCK' });
          return;
        }

        user.profile = toPublicProfile(senderUpdated);

        const giftPath = `receivedGifts.${giftId}`;
        const partnerUpdated = await User.findOneAndUpdate(
          { uid: partner.uid },
          { $inc: { [giftPath]: 1 } },
          { returnDocument: 'after' }
        ).lean();

        if (partnerUpdated) {
          partner.profile = toPublicProfile(partnerUpdated);
        }

        emitToUid(uid, 'wallet_updated', {
          wallet: {
            inventory: sanitizeWalletInventory(senderUpdated.wallet && senderUpdated.wallet.inventory),
            lastDailyClaim: (senderUpdated.wallet && senderUpdated.wallet.lastDailyClaim) || 0,
            streak: (senderUpdated.wallet && senderUpdated.wallet.streak) || 0,
            maxStreak: (senderUpdated.wallet && senderUpdated.wallet.maxStreak) || 0
          },
          gamification: user.profile.gamification,
          claimed: false
        });
      }

      emitToUid(uid, 'gift_sent', {
        giftId,
        partnerGifts: partner.profile.receivedGifts,
        partnerGamification: partner.profile.gamification
      });

      emitToUid(partner.uid, 'receive_gift', {
        giftId,
        fromName: user.profile ? user.profile.name : '',
        totalGifts: partner.profile.receivedGifts,
        gamification: partner.profile.gamification
      });
      pushNotification(partner.uid, {
        type: 'gift',
        fromName: user.profile ? user.profile.name : '',
        meta: giftId
      });
    } catch (err) {
      console.error('send_gift DB error:', err.message);
    }
  });

socket.on('save_partner', async () => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid) return;

    const partner = sessions.get(user.partnerUid);
    if (!partner || !partner.profile) return;
    if (isBlockedBetween(user, partner)) return;

    if (isDbReady()) {
      try {
        await User.updateOne({ uid }, { $addToSet: { savedUids: partner.uid } });
      } catch (err) {
        console.error('save_partner DB error:', err.message);
      }
    }

    emitToUid(uid, 'partner_saved', { contact: partner.profile });
    emitToUid(partner.uid, 'partner_saved_you', {
      fromUid: uid,
      fromName: user.profile ? user.profile.name : ''
    });
    pushNotification(partner.uid, { type: 'saved', fromName: user.profile ? user.profile.name : '' });

    // Check if both users have now saved each other
    const isMutualNow = await checkIsMutual(uid, partner.uid);
    if (isMutualNow) {
      const pairKey = getPairKey(uid, partner.uid);
      const buf = activeChatBuffers.get(pairKey) || [];

      if (isDbReady() && buf.length > 0) {
        try {
        await Conversation.updateOne(
            { pairKey },
            {
              $setOnInsert: { uids: [uid, partner.uid] },
              $push: { messages: { $each: buf, $slice: -60 } },
              $set: { lastUpdated: new Date() }
            },
            { upsert: true }
          );
          activeChatBuffers.set(pairKey, []);
        } catch (err) {
          console.error('Flush mutual chat buffer error:', err.message);
        }
      }

      emitToUid(uid, 'mutual_contact_unlocked', { partnerUid: partner.uid });
      emitToUid(partner.uid, 'mutual_contact_unlocked', { partnerUid: uid });
    }
  });
  socket.on('remove_saved_contact', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user) return;
    const targetUid = sanitizeUid(data.targetUid, '');
    if (!targetUid) return;

    if (isDbReady()) {
      try {
        await User.updateOne({ uid }, { $pull: { savedUids: targetUid } });
      } catch (err) {
        console.error('remove_saved_contact DB error:', err.message);
      }
    }
  });

  socket.on('check_saved_status', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user) return;
    const uids = Array.isArray(data.uids) ? data.uids.slice(0, 50) : [];
    const cleanUids = uids.map((u) => sanitizeUid(u, '')).filter((u) => u && !user.blockedUids.has(u));
    const statuses = {};

    const dbProfiles = new Map();
    if (isDbReady() && cleanUids.length > 0) {
      try {
        const docs = await User.find({
          uid: { $in: cleanUids },
          blockedUids: { $ne: uid },
          isBanned: { $ne: true }
        })
          .select('uid username profileCompleted isVerified allowCalls banner bannerPreset profileTheme avatarFrame customStatus name age province job mood bio tags avatar likes receivedGifts posts reportCount sentGiftsCount bonusXp wallet.streak wallet.maxStreak')
          .lean();

        docs.forEach((d) => dbProfiles.set(d.uid, toPublicProfile(d)));
      } catch (err) {
        console.error('check_saved_status DB error:', err.message);
      }
    }

    cleanUids.forEach((targetUid) => {
      const targetUser = sessions.get(targetUid);
      const dbProf = dbProfiles.get(targetUid);

      if (targetUser && targetUser.sockets.size > 0 && targetUser.profile && !isBlockedBetween(user, targetUser)) {
        statuses[targetUid] = {
          state: targetUser.partnerUid ? 'busy' : 'online',
          profile: targetUser.profile
        };
      } else if (dbProf) {
        statuses[targetUid] = {
          state: 'offline',
          profile: dbProf
        };
      } else {
        statuses[targetUid] = { state: 'offline' };
      }
    });

    socket.emit('saved_status_update', { statuses });
  });

  socket.on('request_direct_chat', (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.profile) return;

    const targetUid = sanitizeUid(data.targetUid, '');
    if (!targetUid || targetUid === uid) return;

    if (user.partnerUid) {
      socket.emit('direct_chat_error', { code: 'YOU_BUSY' });
      return;
    }

    const targetUser = sessions.get(targetUid);

    if (!targetUser || targetUser.sockets.size === 0 || !targetUser.profile || isBlockedBetween(user, targetUser)) {
      socket.emit('direct_chat_error', { code: 'UNAVAILABLE' });
      return;
    }

    if (targetUser.partnerUid) {
      socket.emit('direct_chat_error', { code: 'PARTNER_BUSY' });
      return;
    }

    pendingInvites.set(targetUid, {
      fromUid: uid,
      createdAt: Date.now()
    });

    emitToUid(targetUid, 'incoming_direct_invite', {
      fromUid: uid,
      fromProfile: user.profile
    });
    pushNotification(targetUid, { type: 'invite', fromName: user.profile ? user.profile.name : '' });

    socket.emit('direct_invite_sent', { targetUid });
  });

  socket.on('respond_direct_invite', (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.profile) return;

    const fromUid = sanitizeUid(data.fromUid, '');
    const accept = Boolean(data.accept);

    const invite = pendingInvites.get(uid);
    if (!invite || invite.fromUid !== fromUid) return;
    pendingInvites.delete(uid);

    emitToUid(uid, 'direct_invite_handled', {}, socket.id);

    const requester = sessions.get(fromUid);
    if (!requester || requester.sockets.size === 0 || isBlockedBetween(user, requester)) return;

    if (!accept) {
      emitToUid(requester.uid, 'direct_invite_declined', { byName: user.profile.name });
      return;
    }

    if (user.partnerUid || requester.partnerUid) {
      emitToUid(requester.uid, 'direct_chat_error', { code: 'PARTNER_BUSY' });
      return;
    }

    startPairChat(requester, user, true);
  });

  socket.on('block_user', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user) return;

    let targetUid = sanitizeUid(data.targetUid, '');
    if (!targetUid && user.partnerUid) targetUid = user.partnerUid;

    if (targetUid && targetUid !== uid) {
      user.blockedUids.add(targetUid);
      if (isDbReady()) {
        try {
          await User.updateOne(
            { uid },
            { $addToSet: { blockedUids: targetUid }, $pull: { savedUids: targetUid } }
          );
        } catch (err) {
          console.error('block_user DB error:', err.message);
        }
      }

      if (isUserOnline(targetUid)) {
        emitToUid(targetUid, 'removed_by_block', { blockerUid: uid });
      }

      if (isDbReady()) {
        const blkPairKey = getPairKey(uid, targetUid);
        Conversation.deleteOne({ pairKey: blkPairKey }).catch(() => {});
      }
    }

    const invite = pendingInvites.get(uid);
    if (invite && invite.fromUid === targetUid) pendingInvites.delete(uid);

    if (user.partnerUid && user.partnerUid === targetUid) {
      disconnectPair(uid, 'blocked', socket.id);
    }

    emitToUid(uid, 'user_blocked', { blockedUid: targetUid });
  });

  socket.on('unblock_all', async () => {
    const user = sessions.get(uid);
    if (!user) return;
    user.blockedUids.clear();
    if (isDbReady()) {
      try {
        await User.updateOne({ uid }, { $set: { blockedUids: [] } });
      } catch (err) {
        console.error('unblock_all DB error:', err.message);
      }
    }
  });

  socket.on('set_allow_calls', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.profile) return;
    const allow = Boolean(data && data.allowCalls);

    user.profile.allowCalls = allow;
    if (isDbReady()) {
      try {
        await User.updateOne({ uid }, { $set: { allowCalls: allow } });
      } catch (err) {
        console.error('set_allow_calls DB error:', err.message);
      }
    }

    emitToUid(uid, 'allow_calls_updated', { allowCalls: allow });
    if (user.partnerUid) {
      emitToUid(user.partnerUid, 'partner_calls_pref_updated', { allowCalls: allow });
    }
  });

  socket.on('call_invite', (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid) return;
    const partner = sessions.get(user.partnerUid);
    if (!partner || !partner.profile) return;

    if (partner.profile.allowCalls === false) {
      socket.emit('call_error', { code: 'CALLS_DISABLED' });
      return;
    }

    const now = Date.now();
    if (now < (user.callCooldownUntil || 0) || now - (user.lastCallAt || 0) < 5000) {
      socket.emit('call_error', { code: 'RATE_LIMITED' });
      return;
    }

    if (user.activeCall || partner.activeCall) {
      socket.emit('call_error', { code: 'BUSY' });
      return;
    }

    user.lastCallAt = now;
    const mode = data.mode === 'audio' ? 'audio' : 'video';
    const callId = 'c_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 6);

    const callObj = {
      id: callId,
      callerUid: uid,
      calleeUid: partner.uid,
      callerSid: socket.id,
      calleeSid: null,
      mode,
      status: 'ringing'
    };

    user.activeCall = callObj;
    partner.activeCall = callObj;

    socket.emit('call_outgoing', { callId, mode });
    emitToUid(partner.uid, 'call_incoming', {
      callId,
      mode,
      fromProfile: user.profile
    });
  });

  socket.on('call_response', (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid || !user.activeCall) return;
    const partner = sessions.get(user.partnerUid);
    if (!partner) return;

    const call = user.activeCall;
    if (data.callId !== call.id || call.calleeUid !== uid || call.status !== 'ringing') return;

    emitToUid(uid, 'call_incoming_handled', {}, socket.id);

    if (!data.accept) {
      const reason = data.reason === 'busy' ? 'busy' : 'declined';
      user.activeCall = null;
      partner.activeCall = null;
      partner.callCooldownUntil = Date.now() + 12000;
      io.to(call.callerSid).emit('call_declined', { callId: call.id, reason });
      return;
    }

    call.status = 'active';
    call.calleeSid = socket.id;
    io.to(call.callerSid).emit('call_accepted', { callId: call.id, mode: call.mode });
  });

  socket.on('call_end', (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.activeCall) return;
    if (data && data.callId && data.callId !== user.activeCall.id) return;

    const call = user.activeCall;
    const cid = call.id;
    user.activeCall = null;

    // Close ringing modal on other devices of caller/callee
    emitToUid(uid, 'call_incoming_handled', {}, socket.id);

    if (user.partnerUid) {
      const partner = sessions.get(user.partnerUid);
      if (partner) {
        partner.activeCall = null;
        emitToUid(partner.uid, 'call_ended', {
          callId: cid,
          reason: sanitizeText(String((data && data.reason) || 'ended'), 30)
        });
      }
    }
  });

  socket.on('webrtc_offer', (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.activeCall || !data.sdp) return;
    const call = user.activeCall;
    if (data.callId !== call.id || call.callerSid !== socket.id || !call.calleeSid) return;
    io.to(call.calleeSid).emit('webrtc_offer', { callId: data.callId, sdp: data.sdp });
  });

  socket.on('webrtc_answer', (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.activeCall || !data.sdp) return;
    const call = user.activeCall;
    if (data.callId !== call.id || call.calleeSid !== socket.id || !call.callerSid) return;
    io.to(call.callerSid).emit('webrtc_answer', { callId: data.callId, sdp: data.sdp });
  });

  socket.on('webrtc_ice', (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.activeCall || !data.candidate) return;
    const call = user.activeCall;
    if (data.callId !== call.id) return;
    const targetSid = socket.id === call.callerSid ? call.calleeSid : call.callerSid;
    if (targetSid) {
      io.to(targetSid).emit('webrtc_ice', { callId: data.callId, candidate: data.candidate });
    }
  });

  socket.on('call_media_state', (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.activeCall) return;
    const call = user.activeCall;
    const targetSid = socket.id === call.callerSid ? call.calleeSid : call.callerSid;
    if (targetSid) {
      io.to(targetSid).emit('call_media_state', {
        micMuted: Boolean(data && data.micMuted),
        camOff: Boolean(data && data.camOff)
      });
    }
  });

  socket.on('leave_chat', () => {
    const user = sessions.get(uid);
    if (!user) return;
    removeFromQueue(uid);
    disconnectPair(uid, 'left', socket.id);
  });

  socket.on('report_user', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.partnerUid) return;

    const reportedUid = user.partnerUid;
    user.blockedUids.add(reportedUid);

    const evidenceSnapshot = Array.isArray(user.recentMessages) ? user.recentMessages.slice(-8) : [];

    if (isDbReady()) {
      try {
        await Report.create({
          reporterUid: uid,
          reportedUid,
          reason: sanitizeText(String(data.reason || 'other'), 60),
          details: sanitizeText(String(data.details || ''), 300),
          evidence: evidenceSnapshot
        });
        await User.updateOne(
          { uid },
          { $addToSet: { blockedUids: reportedUid }, $pull: { savedUids: reportedUid } }
        );
        await User.updateOne({ uid: reportedUid }, { $inc: { reportCount: 1 } });
      } catch (err) {
        console.error('report_user DB error:', err.message);
      }
    }

    if (isUserOnline(reportedUid)) {
      emitToUid(reportedUid, 'removed_by_block', { blockerUid: uid });
    }

    disconnectPair(uid, 'reported', socket.id);
    emitToUid(uid, 'report_submitted', { blockedUid: reportedUid });
  });

  // ==================== GROUP CHATS ====================
  socket.on('group_search_user', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !isDbReady()) return;
    const rawQ = sanitizeText(String(data.query || ''), 32).replace(/^@+/, '');
    if (rawQ.length < 2) {
      socket.emit('group_search_results', { results: [] });
      return;
    }

    try {
      const escaped = rawQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      const excluded = Array.from(user.blockedUids);
      excluded.push(uid);

      const docs = await User.find({
        uid: { $nin: excluded },
        blockedUids: { $ne: uid },
        isBanned: { $ne: true },
        profileCompleted: true,
        $or: [{ usernameLower: regex }, { name: regex }]
      })
        .select('uid username name avatar avatarFrame isVerified')
        .limit(8)
        .lean();

      const results = docs.map((d) => ({
        uid: d.uid,
        username: d.username || '',
        name: d.name || d.username || 'User',
        avatar: d.avatar || '',
        avatarFrame: d.avatarFrame || 'none',
        isVerified: Boolean(d.isVerified),
        online: isUserOnline(d.uid)
      }));

      socket.emit('group_search_results', { results });
    } catch (err) {
      console.error('group_search_user error:', err.message);
    }
  });

  socket.on('group_create', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.profile || !user.profile.profileCompleted || !isDbReady()) return;

    const name = sanitizeText(String(data.name || ''), 40);
    if (name.length < 2) {
      socket.emit('group_error', { code: 'INVALID_GROUP_NAME' });
      return;
    }

    try {
      const existingCount = await Group.countDocuments({ memberUids: uid });
      if (existingCount >= 12) {
        socket.emit('group_error', { code: 'GROUP_LIMIT_REACHED' });
        return;
      }

      const requestedUids = Array.isArray(data.memberUids)
        ? data.memberUids.map((u) => sanitizeUid(u, '')).filter((u) => u && u !== uid && !user.blockedUids.has(u)).slice(0, 24)
        : [];

      const validMembers = requestedUids.length
        ? await User.find({
            uid: { $in: requestedUids },
            blockedUids: { $ne: uid },
            isBanned: { $ne: true },
            profileCompleted: true
          }).select('uid').lean()
        : [];

      const memberUids = [uid];
      validMembers.forEach((m) => {
        if (memberUids.indexOf(m.uid) === -1) memberUids.push(m.uid);
      });

      const themeColor = VALID_BANNER_PRESETS.has(data.themeColor) ? data.themeColor : 'classic';
      let avatar = '';
      if (typeof data.avatar === 'string' && data.avatar.startsWith('data:image/') && data.avatar.length < 350000) {
        avatar = data.avatar;
      }

      const gid = 'g_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex');
      const now = Date.now();
      const created = await Group.create({
        gid,
        name,
        description: sanitizeText(String(data.description || ''), 160),
        avatar,
        themeColor,
        creatorUid: uid,
        adminUids: [uid],
        memberUids,
        lastMessagePreview: '',
        lastActivity: now
      });

      const payload = await buildGroupPayload(created.toObject());
      emitToUid(uid, 'group_added', { group: payload, openNow: true });

      memberUids.forEach((mUid) => {
        if (mUid === uid) return;
        emitToUid(mUid, 'group_added', { group: payload, openNow: false });
        pushNotification(mUid, {
          type: 'group_added',
          fromName: user.profile.name,
          meta: name
        });
      });
    } catch (err) {
      console.error('group_create error:', err.message);
    }
  });

socket.on('group_open', async (data = {}) => {
    if (!isDbReady()) return;
    const gid = sanitizeUid(String(data.gid || ''), '');
    if (!gid) return;

    try {
      const grp = await Group.findOne({ gid, memberUids: uid }).lean();
      if (!grp) return;

      const msgDocs = await GroupMessage.find({ gid }).sort({ timestamp: -1 }).limit(50).lean();

      if (data.hasGroup) {
        const onlineUids = (grp.memberUids || []).filter((mUid) => isUserOnline(mUid));
        socket.emit('group_opened', {
          gid,
          onlineUids,
          messages: msgDocs.reverse()
        });
        return;
      }

      const payload = await buildGroupPayload(grp);
      socket.emit('group_opened', {
        gid,
        group: payload,
        messages: msgDocs.reverse()
      });
    } catch (err) {
      console.error('group_open error:', err.message);
    }
  });

  socket.on('group_send_message', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.profile || !isDbReady()) return;
    const gid = sanitizeUid(String(data.gid || ''), '');
    if (!gid) return;

    const now = Date.now();
    user.msgTimestamps = user.msgTimestamps.filter((ts) => now - ts < 10000);
    if (user.msgTimestamps.length >= 12) {
      socket.emit('rate_limited');
      return;
    }
    user.msgTimestamps.push(now);

    try {
      const grp = await Group.findOne({ gid, memberUids: uid }).lean();
      if (!grp) return;

      const allowedTypes = ['text', 'image', 'audio', 'poll'];
      const type = allowedTypes.includes(data.type) ? data.type : 'text';
      let content = '';
      let poll = null;

      if (type === 'text') {
        content = sanitizeText(data.content, 1500);
        if (!content) return;
      } else if (type === 'image') {
        if (typeof data.content !== 'string' || !data.content.startsWith('data:image/') || data.content.length > 2500000) return;
        content = data.content;
      } else if (type === 'audio') {
        if (typeof data.content !== 'string' || !data.content.startsWith('data:audio/') || data.content.length > 2000000) return;
        content = data.content;
      } else if (type === 'poll') {
        if (!data.poll || typeof data.poll !== 'object') return;
        const q = sanitizeText(String(data.poll.question || ''), 120);
        const opts = Array.isArray(data.poll.options)
          ? data.poll.options.map((o) => sanitizeText(String(o || ''), 60)).filter(Boolean).slice(0, 4)
          : [];
        if (!q || opts.length < 2) return;
        poll = {
          question: q,
          options: opts.map((label) => ({ text: label, votes: [] }))
        };
        content = q;
      }

      let replyTo = null;
      if (data.replyTo && typeof data.replyTo === 'object') {
        replyTo = {
          id: sanitizeText(String(data.replyTo.id || ''), 60),
          senderName: sanitizeText(String(data.replyTo.senderName || ''), 40),
          preview: sanitizeText(String(data.replyTo.preview || ''), 80),
          type: sanitizeText(String(data.replyTo.type || 'text'), 20)
        };
      }

      const msgObj = {
        id: sanitizeText(String(data.id || 'gm_' + now + '_' + Math.random().toString(36).slice(2, 6)), 60),
        gid,
        senderUid: uid,
        senderName: user.profile.name,
        senderAvatar: user.profile.avatar || '',
        senderVerified: Boolean(user.profile.isVerified),
        senderFrame: user.profile.avatarFrame || 'none',
        type,
        content,
        duration: type === 'audio' ? clampInt(data.duration, 0, 120, 0) : 0,
        replyTo,
        poll,
        reactions: {},
        edited: false,
        deleted: false,
        timestamp: now
      };

      await GroupMessage.create(msgObj);
      const preview = type === 'text' ? content.slice(0, 80) : `[${type}]`;
      await Group.updateOne(
        { gid },
        { $set: { lastActivity: now, lastMessagePreview: `${user.profile.name}: ${preview}`.slice(0, 100) } }
      );

      grp.memberUids.forEach((mUid) => {
        emitToUid(mUid, 'group_message', { gid, message: msgObj });
      });
    } catch (err) {
      console.error('group_send_message error:', err.message);
    }
  });

  socket.on('group_poll_vote', async (data = {}) => {
    if (!isDbReady()) return;
    const gid = sanitizeUid(String(data.gid || ''), '');
    const messageId = sanitizeText(String(data.messageId || ''), 60);
    const optIdx = parseInt(data.optionIndex, 10);
    if (!gid || !messageId || isNaN(optIdx)) return;

    try {
      const grp = await Group.findOne({ gid, memberUids: uid }).select('memberUids').lean();
      if (!grp) return;

      const msg = await GroupMessage.findOne({ gid, id: messageId, type: 'poll' });
      if (!msg || !msg.poll || !Array.isArray(msg.poll.options) || !msg.poll.options[optIdx]) return;

      const alreadyVotedThis = Array.isArray(msg.poll.options[optIdx].votes) && msg.poll.options[optIdx].votes.indexOf(uid) !== -1;
      msg.poll.options.forEach((opt) => {
        opt.votes = Array.isArray(opt.votes) ? opt.votes.filter((v) => v !== uid) : [];
      });
      if (!alreadyVotedThis) {
        msg.poll.options[optIdx].votes.push(uid);
      }

      msg.markModified('poll');
      await msg.save();

      const plain = msg.toObject();
      grp.memberUids.forEach((mUid) => {
        emitToUid(mUid, 'group_message_updated', { gid, message: plain });
      });
    } catch (err) {
      console.error('group_poll_vote error:', err.message);
    }
  });

  socket.on('group_message_react', async (data = {}) => {
    if (!isDbReady()) return;
    const gid = sanitizeUid(String(data.gid || ''), '');
    const messageId = sanitizeText(String(data.messageId || ''), 60);
    const emoji = sanitizeText(String(data.emoji || ''), 12);
    if (!gid || !messageId || !emoji) return;

    try {
      const grp = await Group.findOne({ gid, memberUids: uid }).select('memberUids').lean();
      if (!grp) return;

      const msg = await GroupMessage.findOne({ gid, id: messageId });
      if (!msg || msg.deleted) return;

      const reacts = (msg.reactions && typeof msg.reactions === 'object') ? { ...msg.reactions } : {};
      const arr = Array.isArray(reacts[emoji]) ? reacts[emoji].slice() : [];
      const idx = arr.indexOf(uid);
      if (idx === -1) arr.push(uid);
      else arr.splice(idx, 1);

      if (arr.length > 0) reacts[emoji] = arr;
      else delete reacts[emoji];

      msg.reactions = reacts;
      msg.markModified('reactions');
      await msg.save();

      const plain = msg.toObject();
      grp.memberUids.forEach((mUid) => {
        emitToUid(mUid, 'group_message_updated', { gid, message: plain });
      });
    } catch (err) {
      console.error('group_message_react error:', err.message);
    }
  });

  socket.on('group_edit_message', async (data = {}) => {
    if (!isDbReady()) return;
    const gid = sanitizeUid(String(data.gid || ''), '');
    const messageId = sanitizeText(String(data.messageId || ''), 60);
    const newContent = sanitizeText(data.newContent, 1500);
    if (!gid || !messageId || !newContent) return;

    try {
      const grp = await Group.findOne({ gid, memberUids: uid }).select('memberUids').lean();
      if (!grp) return;

      const updated = await GroupMessage.findOneAndUpdate(
        { gid, id: messageId, senderUid: uid, type: 'text', deleted: { $ne: true } },
        { $set: { content: newContent, edited: true } },
        { returnDocument: 'after' }
      ).lean();

      if (!updated) return;
      grp.memberUids.forEach((mUid) => {
        emitToUid(mUid, 'group_message_updated', { gid, message: updated });
      });
    } catch (err) {
      console.error('group_edit_message error:', err.message);
    }
  });

  socket.on('group_delete_message', async (data = {}) => {
    if (!isDbReady()) return;
    const gid = sanitizeUid(String(data.gid || ''), '');
    const messageId = sanitizeText(String(data.messageId || ''), 60);
    if (!gid || !messageId) return;

    try {
      const grp = await Group.findOne({ gid, memberUids: uid }).select('memberUids adminUids').lean();
      if (!grp) return;

      const isAdmin = Array.isArray(grp.adminUids) && grp.adminUids.indexOf(uid) !== -1;
      const filter = isAdmin ? { gid, id: messageId } : { gid, id: messageId, senderUid: uid };

      const updated = await GroupMessage.findOneAndUpdate(
        filter,
        { $set: { deleted: true, content: '', reactions: {}, poll: null } },
        { returnDocument: 'after' }
      ).lean();

      if (!updated) return;
      grp.memberUids.forEach((mUid) => {
        emitToUid(mUid, 'group_message_updated', { gid, message: updated });
      });
    } catch (err) {
      console.error('group_delete_message error:', err.message);
    }
  });

  socket.on('group_typing', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.profile || !isDbReady()) return;
    const gid = sanitizeUid(String(data.gid || ''), '');
    if (!gid) return;

    try {
      const grp = await Group.findOne({ gid, memberUids: uid }).select('memberUids').lean();
      if (!grp) return;
      grp.memberUids.forEach((mUid) => {
        if (mUid === uid) return;
        emitToUid(mUid, 'group_partner_typing', {
          gid,
          uid,
          name: user.profile.name,
          isTyping: Boolean(data.isTyping)
        });
      });
    } catch {}
  });

  socket.on('group_add_members', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.profile || !isDbReady()) return;
    const gid = sanitizeUid(String(data.gid || ''), '');
    const targetUids = Array.isArray(data.targetUids)
      ? data.targetUids.map((u) => sanitizeUid(u, '')).filter((u) => u && !user.blockedUids.has(u)).slice(0, 10)
      : [];
    if (!gid || !targetUids.length) return;

    try {
      const grp = await Group.findOne({ gid, adminUids: uid });
      if (!grp) return;
      const spotsLeft = Math.max(0, 25 - grp.memberUids.length);
      if (spotsLeft <= 0) {
        socket.emit('group_error', { code: 'GROUP_FULL' });
        return;
      }

      const validUsers = await User.find({
        uid: { $in: targetUids, $nin: grp.memberUids },
        blockedUids: { $ne: uid },
        isBanned: { $ne: true },
        profileCompleted: true
      }).select('uid name').limit(spotsLeft).lean();

      if (!validUsers.length) return;

      const addedNames = [];
      validUsers.forEach((u) => {
        grp.memberUids.push(u.uid);
        addedNames.push(u.name);
      });
      const now = Date.now();
      grp.lastActivity = now;
      await grp.save();

      const sysMsg = {
        id: 'gm_' + now + '_' + Math.random().toString(36).slice(2, 6),
        gid,
        senderUid: 'system',
        senderName: '',
        type: 'system',
        content: `${user.profile.name} + ${addedNames.join(', ')}`,
        timestamp: now
      };
      await GroupMessage.create(sysMsg);

      const payload = await buildGroupPayload(grp.toObject());
      grp.memberUids.forEach((mUid) => {
        if (validUsers.some((vu) => vu.uid === mUid)) {
          emitToUid(mUid, 'group_added', { group: payload, openNow: false });
          pushNotification(mUid, { type: 'group_added', fromName: user.profile.name, meta: grp.name });
        } else {
          emitToUid(mUid, 'group_updated', { group: payload });
          emitToUid(mUid, 'group_message', { gid, message: sysMsg });
        }
      });
    } catch (err) {
      console.error('group_add_members error:', err.message);
    }
  });

  socket.on('group_remove_member', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.profile || !isDbReady()) return;
    const gid = sanitizeUid(String(data.gid || ''), '');
    const targetUid = sanitizeUid(String(data.targetUid || uid), '');
    if (!gid || !targetUid) return;

    try {
      const grp = await Group.findOne({ gid, memberUids: uid });
      if (!grp) return;

      const isAdmin = grp.adminUids.includes(uid);
      if (targetUid !== uid && !isAdmin) return;
      if (targetUid === grp.creatorUid && targetUid !== uid) return;

      const targetDoc = await User.findOne({ uid: targetUid }).select('name').lean();
      grp.memberUids = grp.memberUids.filter((m) => m !== targetUid);
      grp.adminUids = grp.adminUids.filter((a) => a !== targetUid);

      if (grp.memberUids.length === 0) {
        await Promise.all([Group.deleteOne({ gid }), GroupMessage.deleteMany({ gid })]);
        emitToUid(targetUid, 'group_removed', { gid });
        return;
      }

      if (grp.adminUids.length === 0) {
        grp.adminUids.push(grp.memberUids[0]);
      }

      const now = Date.now();
      grp.lastActivity = now;
      await grp.save();

      const sysMsg = {
        id: 'gm_' + now + '_' + Math.random().toString(36).slice(2, 6),
        gid,
        senderUid: 'system',
        type: 'system',
        content: (targetDoc ? targetDoc.name : 'Member') + (targetUid === uid ? ' 🚪' : ' ⛔'),
        timestamp: now
      };
      await GroupMessage.create(sysMsg);

      emitToUid(targetUid, 'group_removed', { gid });
      const payload = await buildGroupPayload(grp.toObject());
      grp.memberUids.forEach((mUid) => {
        emitToUid(mUid, 'group_updated', { group: payload });
        emitToUid(mUid, 'group_message', { gid, message: sysMsg });
      });
    } catch (err) {
      console.error('group_remove_member error:', err.message);
    }
  });

  socket.on('group_update_info', async (data = {}) => {
    if (!isDbReady()) return;
    const gid = sanitizeUid(String(data.gid || ''), '');
    if (!gid) return;

    try {
      const grp = await Group.findOne({ gid, adminUids: uid });
      if (!grp) return;

      if (typeof data.name === 'string' && sanitizeText(data.name, 40).length >= 2) {
        grp.name = sanitizeText(data.name, 40);
      }
      if (typeof data.description === 'string') {
        grp.description = sanitizeText(data.description, 160);
      }
      if (typeof data.pinnedText === 'string') {
        grp.pinnedText = sanitizeText(data.pinnedText, 140);
      }
      if (typeof data.themeColor === 'string' && VALID_BANNER_PRESETS.has(data.themeColor)) {
        grp.themeColor = data.themeColor;
      }
      if (typeof data.avatar === 'string') {
        if (data.avatar === '') grp.avatar = '';
        else if (data.avatar.startsWith('data:image/') && data.avatar.length < 350000) grp.avatar = data.avatar;
      }

      await grp.save();
      const payload = await buildGroupPayload(grp.toObject());
      grp.memberUids.forEach((mUid) => {
        emitToUid(mUid, 'group_updated', { group: payload });
      });
    } catch (err) {
      console.error('group_update_info error:', err.message);
    }
  });

  socket.on('group_roll_fun', async (data = {}) => {
    const user = sessions.get(uid);
    if (!user || !user.profile || !isDbReady()) return;
    const gid = sanitizeUid(String(data.gid || ''), '');
    if (!gid) return;

    const now = Date.now();
    if (now - (user.lastGameAt || 0) < 1500) return;
    user.lastGameAt = now;

    try {
      const grp = await Group.findOne({ gid, memberUids: uid }).select('memberUids').lean();
      if (!grp) return;

      let text = '';
      if (data.kind === 'dice') {
        const roll = Math.floor(Math.random() * 6) + 1;
        text = `🎲 ${user.profile.name}: ${roll}`;
      } else {
        const q = GROUP_FUN_TOPICS[Math.floor(Math.random() * GROUP_FUN_TOPICS.length)];
        const lang = data.lang === 'en' ? 'en' : 'fa';
        text = `💡 ${q[lang]}`;
      }

      const sysMsg = {
        id: 'gm_' + now + '_' + Math.random().toString(36).slice(2, 6),
        gid,
        senderUid: 'system',
        type: 'system',
        content: text,
        timestamp: now
      };
      await GroupMessage.create(sysMsg);
      grp.memberUids.forEach((mUid) => {
        emitToUid(mUid, 'group_message', { gid, message: sysMsg });
      });
    } catch (err) {
      console.error('group_roll_fun error:', err.message);
    }
  });

  socket.on('disconnect', () => {
    socketToUid.delete(socket.id);
    const user = sessions.get(uid);
    if (!user) return;

    user.sockets.delete(socket.id);

    // If the closed device was the one on an active WebRTC call, end the call cleanly
    if (user.activeCall && (user.activeCall.callerSid === socket.id || user.activeCall.calleeSid === socket.id)) {
      const cid = user.activeCall.id;
      const pUid = user.partnerUid;
      user.activeCall = null;
      if (pUid) {
        const partner = sessions.get(pUid);
        if (partner) {
          partner.activeCall = null;
          emitToUid(pUid, 'call_ended', { callId: cid, reason: 'disconnected' });
        }
      }
    }

    // Only leave queue / disconnect chat when ALL devices for this account are closed
    if (user.sockets.size === 0) {
      removeFromQueue(uid);
      disconnectPair(uid, 'disconnected');
      pendingInvites.delete(uid);
      sessions.delete(uid);
      broadcastOnlineCount();
    }
  });
});

server.listen(PORT, () => {
  console.log(`Daryab server running on http://localhost:${PORT}`);
});
