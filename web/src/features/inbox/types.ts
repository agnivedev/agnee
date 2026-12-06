export type Chat = {
  id: string;
  name: string;
  preview: string;
  lastSenderName?: string | null;
  /** Nomor HP asli (digit); kosong untuk grup dan @lid yang nomornya belum terbaca. */
  phone?: string | null;
  timestamp: number;
  unreadCount: number;
  isGroup: boolean;
  pinned: boolean;
  archived: boolean;
  /** Nomor yang menerima percakapan ini (kosong untuk Cloud API/demo). */
  connectionId?: string | null;
  connectionLabel?: string | null;
};

export type InboxNumber = { id: string; label: string; phase: string; lowMemory?: boolean };

export type QuotedMessage = {
  id: string | null;
  body: string;
  type: string;
  fromMe: boolean;
  senderName?: string | null;
  senderId?: string | null;
};

export type Message = {
  id: string;
  body: string;
  caption?: string;
  mimetype?: string | null;
  /** Hanya untuk dokumen: nama file dan ukuran aslinya dari WhatsApp. */
  filename?: string | null;
  filesize?: number | null;
  fromMe: boolean;
  timestamp: number;
  type: string;
  ack: number;
  senderName?: string | null;
  senderId?: string | null;
  inlineImage?: string | null;
  inlineImageExtension?: string | null;
  /** Untuk pesan keluar: disusun AI, diketik anggota tim yang mana, atau bagian broadcast. */
  authorKind?: 'ai' | 'human' | 'broadcast';
  authorName?: string | null;
  quoted?: QuotedMessage | null;
  call?: { isVideo: boolean; result: string | null; duration: number | null } | null;
  /** Only for type 'revoked': the original text, recovered from before it
   *  was deleted (see `withRevokedBodies` server-side). Absent when we never
   *  had a copy — the deleted placeholder is shown instead. */
  revokedBody?: string | null;
  /** Dari riwayat DB (/stored-messages), bukan WhatsApp: tidak bisa dikutip, disunting, atau dibuka medianya. */
  stored?: boolean;
};

export type WhatsappConnectionState = {
  connectionId: string;
  label?: string | null;
  isPrimary?: boolean;
  isActive?: boolean;
  phase: string;
  account?: string | null;
  lowMemory?: boolean;
};

export type WhatsappStatus = {
  phase: string;
  /** Keadaan SEMUA nomor company; hanya ada di status tanpa `connectionId`. */
  connections?: WhatsappConnectionState[];
  /** Nomor yang dilaporkan status ini; null bila company belum punya nomor. */
  connectionId?: string | null;
  account?: string | null;
  hasQr?: boolean;
  demoMode?: boolean;
  syncPercent?: number;
  lastError?: string;
  /** Alasan putus terakhir dari WhatsApp (LOGOUT, CONFLICT, ...). */
  disconnectReason?: string | null;
  /** Batas QR tanpa scan; sesudahnya server mematikan Chromium. */
  qrExpiresAt?: string | null;
  /** Sisa umur QR menurut jam server; lihat localQrExpiry. */
  qrExpiresInMs?: number | null;
  qrExpired?: boolean;
  /** Server menahan nomor ini karena memori host tidak cukup. */
  lowMemory?: boolean;
};

export type Routing = {
  mode: 'ai' | 'human';
  assigneeUserId: string | null;
  dueAt?: string | null;
};

export type HandoffCard = {
  summary: string[];
  promises: string[];
  collected: Record<string, string>;
  suggestedReply: string;
};

export type Handoff = {
  toMode: string;
  toName?: string | null;
  fromName?: string | null;
  createdByName?: string | null;
  note?: string | null;
  reason?: string | null;
  card?: HandoffCard | null;
  aiConstraints?: string | null;
  createdAt: string;
};

export type Note = {
  authorName?: string | null;
  body: string;
  createdAt: string;
};

export type TeamMember = {
  id: string;
  displayName?: string | null;
  email: string;
  role: string;
  status: string;
  presence?: string;
};

export type PipelineStage = 'cold' | 'warm' | 'hot' | 'closing' | 'lost' | 'on_hold';

export type Lead = {
  chatId: string;
  stage?: string | null;
  score?: number | string | null;
  title?: string | null;
  detail?: string | null;
  assignee?: string | null;
  pipelineStage?: PipelineStage | null;
  pipelineStageSuggested?: PipelineStage | null;
  pipelineStageSuggestedReason?: string | null;
  pipelineStageUpdatedBy?: string | null;
  pipelineStageReason?: string | null;
};

/** Satu baris dari GET /v1/leads/pipeline — dipakai board Kanban. */
export type PipelineLead = {
  chatId: string;
  phone?: string | null;
  contactName?: string | null;
  title?: string | null;
  detail?: string | null;
  pipelineStage: PipelineStage;
  pipelineStageSuggested?: PipelineStage | null;
  pipelineStageSuggestedReason?: string | null;
  pipelineStageUpdatedBy?: string | null;
  pipelineStageReason?: string | null;
};

export type Attachment = {
  data: string;
  mimetype: string;
  filename: string;
  filesize: number;
};

export type MediaTarget = {
  src: string;
  title: string;
  filename: string;
  kind: 'image' | 'video' | 'audio' | 'document';
  /** Pratinjau kecil yang sudah ada di browser; dipakai bila file aslinya tidak bisa diunduh lagi. */
  fallbackSrc?: string | null;
};
