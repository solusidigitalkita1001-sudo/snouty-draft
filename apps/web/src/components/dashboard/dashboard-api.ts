/**
 * Panggilan API dashboard admin (P26-05). Peran diperiksa API (`InternalRoleGuard`); klien hanya
 * menyesuaikan tampilan — 401/403 berarti halaman ini bukan untuk akun tersebut.
 */
import { apiFetch, authHeaders } from '../auth/session';

const BASE = '/api/v1/internal';

export type Stage = 'aware' | 'appeal' | 'ask' | 'act' | 'advocate';
export type Priority = 'hot' | 'warm' | 'cold';
export type Scale = 'house' | 'building' | 'district';
export type LeadStatus = 'new' | 'contacted' | 'quoted' | 'won' | 'lost';

export interface ProspectItem {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string | null;
  readonly registeredAt: string;
  readonly stage: Stage;
  readonly stageReachedAt: string;
  readonly lastActivityAt: string;
  readonly scale: Scale;
  readonly score: number;
  readonly priority: Priority;
  readonly salesContactConsent: boolean;
  readonly salesRequestedAt: string | null;
  readonly contactable: boolean;
  readonly conversationCount: number;
  readonly lead: {
    readonly salesUserId: string;
    readonly salesName: string;
    readonly status: LeadStatus;
    readonly assignedAt: string;
  } | null;
}

export interface ProspectFilter {
  readonly stage?: Stage | undefined;
  readonly priority?: Priority | undefined;
  readonly scale?: Scale | undefined;
  readonly assignment?: 'assigned' | 'unassigned' | undefined;
  readonly q?: string | undefined;
}

export interface SalesMember {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly openLeads: number;
}

export type Loaded<T> =
  | { readonly kind: 'ok'; readonly value: T }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'failed' };

async function get<T>(path: string): Promise<Loaded<T>> {
  try {
    const response = await apiFetch(path, { credentials: 'include', headers: authHeaders() });
    if (response.status === 401 || response.status === 403) return { kind: 'forbidden' };
    if (!response.ok) return { kind: 'failed' };
    return { kind: 'ok', value: (await response.json()) as T };
  } catch {
    return { kind: 'failed' };
  }
}

/** Galat stabil dari API untuk aksi tulis; `null` = berhasil. */
async function send(
  method: 'POST' | 'DELETE',
  path: string,
  body?: Record<string, unknown>,
): Promise<string | null> {
  try {
    const response = await apiFetch(path, {
      method,
      credentials: 'include',
      headers: {
        ...authHeaders(),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (response.ok) return null;
    const error = (await response.json().catch(() => ({}))) as {
      error?: { code?: string; details?: { reason?: string } };
    };
    return error.error?.details?.reason ?? error.error?.code ?? 'GENERIC';
  } catch {
    return 'GENERIC';
  }
}

export type ProspectSort = 'priority' | 'name' | 'stage' | 'activity' | 'registered';

/** Satu halaman daftar pelanggan: saringan, urutan, dan halamannya dikerjakan server. */
export interface ProspectQuery extends ProspectFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly sort: ProspectSort;
  readonly order: 'asc' | 'desc';
}

export interface ProspectPage {
  /** Jumlah per tahap dan per prioritas dari SEMUA pelanggan, sebelum saringan. */
  readonly funnel: Readonly<Record<Stage, number>>;
  readonly priorities: Readonly<Record<Priority, number>>;
  /** Yang lolos saringan, di semua halaman. */
  readonly matched: number;
  readonly contactable: number;
  readonly page: number;
  readonly pageSize: number;
  readonly items: readonly ProspectItem[];
}

export function fetchProspects(request: ProspectQuery): Promise<Loaded<ProspectPage>> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(request)) {
    if (typeof value === 'number') params.set(key, String(value));
    else if (typeof value === 'string' && value !== '') params.set(key, value);
  }
  const query = params.toString();
  return get(`${BASE}/prospects${query ? `?${query}` : ''}`);
}

export const assignProspect = (userId: string, salesUserId: string) =>
  send('POST', `${BASE}/prospects/${userId}/assign`, { salesUserId });

export const fetchSalesTeam = () =>
  get<{ readonly items: readonly SalesMember[] }>(`${BASE}/sales-team`);

export const addSalesMember = (email: string) => send('POST', `${BASE}/sales-team`, { email });

export const removeSalesMember = (userId: string) => send('DELETE', `${BASE}/sales-team/${userId}`);

// ── Dashboard sales (P26-06) ────────────────────────────────────────────────

export interface LeadProject {
  readonly conversationId: string;
  readonly title: string | null;
  readonly updatedAt: string;
  readonly buildingType: string | null;
  readonly floors: number | null;
  readonly bathrooms: number | null;
  readonly waterSource: string | null;
  readonly caseId: string | null;
  readonly headline: string | null;
  readonly mainSize: string | null;
  readonly products: readonly {
    readonly name: string;
    readonly family: string | null;
    readonly size: string | null;
  }[];
}

export interface LeadDetail {
  readonly status: LeadStatus;
  readonly lostReason: string | null;
  readonly assignedAt: string;
  /** Kapan prospek ini ditengok lagi (P27-09); `null` = belum dijadwalkan. */
  readonly followUpAt: string | null;
  readonly context: { readonly text: string; readonly generatedAt: string } | null;
  readonly prospect: ProspectItem | null;
  readonly facts: {
    readonly projects: readonly LeadProject[];
    readonly reports: number;
    readonly shares: number;
    readonly salesRequest: { readonly source: string; readonly at: string } | null;
    readonly quotes: readonly { readonly text: string; readonly at: string }[];
  };
}

export interface TranscriptLine {
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly at: string;
}

/** Satu baris jejak tindak lanjut (P27-09). */
export interface LeadActivityItem {
  readonly id: string;
  readonly kind: 'note' | 'status' | 'follow_up' | 'assigned';
  readonly actorName: string | null;
  readonly note: string | null;
  readonly status: LeadStatus | null;
  readonly followUpAt: string | null;
  readonly at: string;
}

const LEADS = `${BASE}/leads`;

export const fetchMyLeads = () => get<{ readonly items: readonly ProspectItem[] }>(`${LEADS}/mine`);

export const fetchLead = (userId: string) => get<LeadDetail>(`${LEADS}/${userId}`);

export const fetchLeadActivity = (userId: string) =>
  get<{ readonly items: readonly LeadActivityItem[] }>(`${LEADS}/${userId}/activity`);

export const addLeadNote = (userId: string, note: string) =>
  send('POST', `${LEADS}/${userId}/notes`, { note });

/** `null` menghapus jadwalnya. */
export const setLeadFollowUp = (userId: string, at: string | null) =>
  send('POST', `${LEADS}/${userId}/follow-up`, { at });

export const setLeadStatus = (userId: string, status: LeadStatus, lostReason?: string) =>
  send('POST', `${LEADS}/${userId}/status`, {
    status,
    ...(lostReason !== undefined ? { lostReason } : {}),
  });

/** Paragraf konteks baru; `null` bila model tidak tersedia atau paragrafnya gagal pagar. */
export async function refreshLeadContext(
  userId: string,
): Promise<{ readonly text: string; readonly generatedAt: string } | null | 'failed'> {
  try {
    const response = await apiFetch(`${LEADS}/${userId}/context`, {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(),
    });
    if (!response.ok) return 'failed';
    const body = (await response.json()) as {
      context: { text: string; generatedAt: string } | null;
    };
    return body.context;
  } catch {
    return 'failed';
  }
}

export const fetchTranscript = (userId: string, conversationId: string) =>
  get<{ readonly items: readonly TranscriptLine[] }>(
    `${LEADS}/${userId}/conversations/${conversationId}`,
  );

// ── Dashboard pasar (P26-07) ────────────────────────────────────────────────

export interface AggregateResult {
  readonly buckets: readonly { readonly key: string; readonly count: number }[];
  readonly suppressedGroups: number;
  readonly suppressedEvents: number;
}

export interface MapDemand {
  readonly provinces: readonly {
    readonly name: string;
    readonly count: number;
    /** Berapa dari `count` yang kotanya tercatat; sisanya hanya membawa provinsi. */
    readonly withCity?: number;
  }[];
  readonly points: readonly {
    readonly city: string;
    readonly province: string;
    readonly lat: number;
    readonly lng: number;
    readonly count: number;
  }[];
  readonly withoutRegion: number;
  readonly suppressedPoints: number;
}

export interface MarketDashboard {
  readonly fromDay: string;
  readonly total: number;
  readonly regional: AggregateResult;
  readonly productInterest: AggregateResult;
  readonly projects: AggregateResult;
  readonly scope: {
    readonly total: number;
    readonly routedToTechnical: number;
    readonly ratio: number;
  };
  readonly drainage: number;
  readonly map: MapDemand;
  readonly funnel: {
    readonly started: number;
    readonly reachedSolution: number;
    readonly routedToTechnical: number;
    readonly requestedQuotation: number;
  };
}

export const fetchMarket = (days: number) => get<MarketDashboard>(`${BASE}/market?days=${days}`);

// ── Antrean teknis (P29-01) ─────────────────────────────────────────────────

export type HandoffStatus = 'QUEUED' | 'IN_REVIEW' | 'RESOLVED' | 'CLOSED';

export interface HandoffCase {
  readonly id: string;
  readonly reason: string;
  readonly captured: readonly { readonly label: string; readonly value: string }[];
  readonly status: HandoffStatus;
  readonly submitter: {
    readonly name: string;
    readonly email: string;
    readonly phone: string | null;
  } | null;
  /** Orang teknis yang sedang mengerjakannya (P39-03), atau yang menjawabnya bila sudah selesai. */
  readonly assignee: { readonly name: string } | null;
  /** Kasus ini dipegang akun yang sedang masuk. */
  readonly mine: boolean;
  /** Jawaban tim teknis; `null` selama belum dijawab (P40-50). */
  readonly resolutionNote: string | null;
  /** Kalimat pelanggan sendiri, urut waktu (P39-04). */
  readonly said: readonly string[];
  readonly createdAt: string;
  readonly dueAt: string;
  readonly resolvedAt: string | null;
  readonly overdue: boolean;
}

export interface HandoffQueue {
  readonly open: readonly HandoffCase[];
  readonly closed: readonly HandoffCase[];
  readonly slaHours: number;
}

export const fetchHandoffQueue = () => get<HandoffQueue>(`${BASE}/handoff`);

/** Menutup kasus (`RESOLVED`) wajib membawa jawabannya; API menolak tanpa itu. */
export const setHandoffStatus = (id: string, status: HandoffStatus, note?: string) =>
  send('POST', `${BASE}/handoff/${id}/status`, {
    status,
    ...(note !== undefined ? { note } : {}),
  });

// ── Katalog produk (P29-02) ─────────────────────────────────────────────────

export interface CatalogVersionRow {
  readonly id: string;
  readonly label: string;
  readonly sourceDocument: string;
  readonly kind: 'pralon' | 'sample';
  readonly status: 'draft' | 'active' | 'archived';
  readonly effectiveFrom: string;
  readonly importedBy: string;
}

export const fetchCatalogVersions = () =>
  get<{ readonly items: readonly CatalogVersionRow[] }>(`${BASE}/catalog/versions`);

export interface CatalogUploadIssue {
  /** 0 = berkasnya, bukan satu baris. */
  readonly rowNumber: number;
  readonly column: string;
  readonly message: string;
}

export type CatalogUploadResult =
  | { readonly kind: 'loaded'; readonly rows: number }
  | {
      readonly kind: 'issues';
      readonly rowsRejected: number;
      readonly issues: readonly CatalogUploadIssue[];
    }
  | { readonly kind: 'refused'; readonly reason: string; readonly line: number | null };

export async function uploadCatalog(input: {
  readonly file: File;
  readonly label: string;
  readonly sourceDocument: string;
}): Promise<CatalogUploadResult> {
  const form = new FormData();
  form.append('label', input.label);
  form.append('sourceDocument', input.sourceDocument);
  form.append('file', input.file);
  try {
    // Tanpa `content-type`: browser yang menulis batas multipart-nya.
    const response = await apiFetch(`${BASE}/catalog/imports`, {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(),
      body: form,
    });
    const body = (await response.json().catch(() => ({}))) as {
      catalogVersionId?: string | null;
      rowsAccepted?: number;
      rowsRejected?: number;
      issues?: readonly CatalogUploadIssue[];
      error?: { details?: { reason?: string; line?: number } };
    };
    if (!response.ok) {
      return {
        kind: 'refused',
        reason: body.error?.details?.reason ?? 'generic',
        line: body.error?.details?.line ?? null,
      };
    }
    if (body.catalogVersionId) return { kind: 'loaded', rows: body.rowsAccepted ?? 0 };
    return { kind: 'issues', rowsRejected: body.rowsRejected ?? 0, issues: body.issues ?? [] };
  } catch {
    return { kind: 'refused', reason: 'generic', line: null };
  }
}

export const promoteCatalogVersion = (id: string) =>
  send('POST', `${BASE}/catalog/versions/${id}/promote`);

// ── Video Instagram (P41-02) ────────────────────────────────────────────────

export type VideoStatus = 'pending' | 'approved' | 'hidden';
export type VideoTopic = 'product' | 'installation' | 'usage';

export interface VideoTags {
  readonly families: readonly string[];
  readonly topics: readonly VideoTopic[];
}

export interface VideoCard {
  readonly id: string;
  readonly permalink: string;
  readonly caption: string;
  /** Alamat di origin sendiri; `null` = belum ada salinan sampulnya. */
  readonly thumbnailUrl: string | null;
  readonly mediaKind: 'reel' | 'video';
  readonly publishedAt: string;
  readonly status: VideoStatus;
  readonly tags: VideoTags;
  /** Saran dari isi keterangan; `null` = belum dihitung. */
  readonly suggested: VideoTags | null;
  readonly gone: boolean;
}

export type VideoSyncFailure = 'auth' | 'rate_limited' | 'unavailable' | 'invalid_response';

export interface VideoBoard {
  readonly connected: boolean;
  readonly counts: Readonly<Record<VideoStatus, number>>;
  readonly families: readonly string[];
  readonly lastSync: {
    readonly at: string;
    readonly outcome: 'ok' | 'failed';
    readonly failure: VideoSyncFailure | null;
    readonly added: number;
  } | null;
  readonly status: VideoStatus;
  readonly videos: readonly VideoCard[];
}

export type VideoSyncOutcome =
  | { readonly kind: 'not_connected' }
  | { readonly kind: 'busy' }
  | { readonly kind: 'ok'; readonly fetched: number; readonly added: number }
  | { readonly kind: 'failed'; readonly reason: VideoSyncFailure };

export const fetchVideoBoard = (status: VideoStatus) =>
  get<VideoBoard>(`${BASE}/videos?status=${status}`);

export const reviewVideo = (id: string, status: VideoStatus, tags: VideoTags) =>
  send('POST', `${BASE}/videos/${id}/review`, {
    status,
    families: [...tags.families],
    topics: [...tags.topics],
  });

/** Menarik sekarang. `null` = permintaannya sendiri gagal (jaringan, atau bukan admin). */
export async function syncVideos(): Promise<VideoSyncOutcome | null> {
  try {
    const response = await apiFetch(`${BASE}/videos/sync`, {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(),
    });
    if (!response.ok) return null;
    return (await response.json()) as VideoSyncOutcome;
  } catch {
    return null;
  }
}

// ── Validasi aturan teknik (P31-82) ─────────────────────────────────────────

export type RuleStatus = 'REQUIRES_DOMAIN_VALIDATION' | 'VALIDATED' | 'REJECTED';

export interface RuleExample {
  readonly name: string;
  readonly input: unknown;
  readonly output: unknown;
  readonly explanation: string;
}

export interface RuleCard {
  readonly ruleId: string;
  /** Nama aturan dalam bahasa biasa; `null` bila belum bernama. */
  readonly title: string | null;
  readonly version: number;
  readonly category: string;
  readonly standard: string | null;
  readonly status: RuleStatus;
  readonly why: string | null;
  readonly examples: readonly RuleExample[];
  readonly decision: {
    readonly decision: 'approved' | 'rejected';
    readonly by: string;
    readonly at: string;
    readonly note: string | null;
  } | null;
}

export interface RuleBoard {
  readonly priority: readonly RuleCard[];
  readonly rest: readonly RuleCard[];
  readonly signedOff: number;
  readonly total: number;
}

export const fetchRuleBoard = (locale: string) =>
  get<RuleBoard>(`${BASE}/rules?locale=${encodeURIComponent(locale)}`);

export const decideRule = (
  ruleId: string,
  version: number,
  decision: 'approved' | 'rejected',
  note: string,
) =>
  send('POST', `${BASE}/rules/${ruleId}/${version}/decision`, {
    decision,
    ...(note === '' ? {} : { note }),
  });

export const withdrawRuleDecision = (ruleId: string, version: number) =>
  send('DELETE', `${BASE}/rules/${ruleId}/${version}/decision`);

// ── Pertanyaan tak terjawab (P41-01) ────────────────────────────────────────

export type UnansweredReason =
  | 'no_source'
  | 'knowledge_gap'
  | 'not_in_catalog'
  | 'spec_missing'
  | 'overview_fallback'
  | 'company_unknown'
  | 'not_understood'
  | 'out_of_scope'
  | 'technical_handoff'
  | 'timed_out';

export type UnansweredView = 'open' | 'handled';

export interface UnansweredSentence {
  readonly id: string;
  readonly sentence: string;
  readonly reason: UnansweredReason;
  readonly occurredOn: string;
  readonly handledOn: string | null;
}

export interface UnansweredReasonCount {
  readonly reason: UnansweredReason;
  readonly count: number;
}

/** Kalimat yang maknanya berdekatan; `representative` adalah bentuk yang paling sering ditulis. */
export interface UnansweredGroup {
  readonly id: string;
  readonly representative: string;
  readonly count: number;
  readonly reasons: readonly UnansweredReasonCount[];
  readonly firstOn: string;
  readonly lastOn: string;
  readonly sentences: readonly UnansweredSentence[];
}

export interface UnansweredReport {
  readonly days: number;
  readonly fromDay: string;
  readonly view: UnansweredView;
  readonly total: number;
  readonly truncated: boolean;
  readonly reasons: readonly UnansweredReasonCount[];
  readonly groups: readonly UnansweredGroup[];
}

export const fetchUnanswered = (days: number, view: UnansweredView) =>
  get<UnansweredReport>(`${BASE}/unanswered?days=${days}&view=${view}`);

/** Tandanya melekat pada kalimat, bukan pada kelompok: kelompok dibentuk ulang tiap layar dibuka. */
export const markUnansweredHandled = (sentenceIds: readonly string[], handled: boolean) =>
  send('POST', `${BASE}/unanswered/handled`, { sentenceIds, handled });

// ── Penilaian jawaban (P42-48) ──────────────────────────────────────────────

export type FeedbackReason = 'wrong' | 'off_topic' | 'incomplete' | 'unclear';

export interface FeedbackItem {
  readonly messageId: string;
  readonly question: string | null;
  readonly answer: string;
  readonly reason: FeedbackReason | null;
  readonly createdAt: string;
}

export interface FeedbackReport {
  readonly days: number;
  readonly up: number;
  readonly down: number;
  readonly items: readonly FeedbackItem[];
}

export const fetchFeedback = (days: number, view: UnansweredView) =>
  get<FeedbackReport>(`${BASE}/feedback?days=${days}&view=${view}`);

export const markFeedbackHandled = (messageId: string, handled: boolean) =>
  send('POST', `${BASE}/feedback/handled`, { messageId, handled });

// ── Target (P42-52) ─────────────────────────────────────────────────────────

export type TargetKey = 'consultations' | 'accounts' | 'reports' | 'won' | 'wrong';

export interface TargetResult {
  readonly key: TargetKey;
  readonly unit: 'count' | 'percent';
  /** `null` = belum ada pembaginya bulan itu. */
  readonly value: number | null;
  readonly target: number;
  readonly met: boolean | null;
  readonly part: number;
  readonly total: number | null;
}

export interface UsageReport {
  readonly month: string;
  readonly currentMonth: string;
  readonly beforeTargets: boolean;
  readonly targets: readonly TargetResult[];
}

/** Tanpa bulan: bulan berjalan menurut server. */
export const fetchUsage = (month: string | null) =>
  get<UsageReport>(`${BASE}/usage${month === null ? '' : `?month=${month}`}`);
