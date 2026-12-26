import { z } from 'zod';
import { JOIN_NAME_MAX, JOIN_NAME_MIN, MAX_ANSWER_LEN } from './constants.js';

export const RoundStateSchema = z.enum([
  'LOBBY',
  'QUESTION_OPEN',
  'LOCKED',
  'VERIFYING',
  'REVIEW',
  'SCORING',
  'REVEAL',
  'FINISHED',
]);

export const VerdictStatusSchema = z.enum(['valid', 'invalid', 'pending']);
export const VerdictSourceSchema = z.enum(['bank', 'fuzzy', 'cache', 'llm', 'admin']);

export const VerdictSchema = z
  .object({
    status: VerdictStatusSchema,
    answerId: z.string().min(1).nullable(),
    confidence: z.number().min(0).max(1),
    source: VerdictSourceSchema,
    suggestedCanonical: z.string().min(1).nullable(),
  })
  .refine((v) => (v.status === 'valid') === (v.answerId !== null), {
    message: 'answerId must be non-null if and only if status is valid',
  });

export const LeaderboardEntrySchema = z.object({
  playerId: z.string().min(1),
  name: z.string().min(1),
  score: z.number(),
  rank: z.number().int().positive(),
});

export const PendingGroupSchema = z.object({
  normalized: z.string().min(1),
  rawExamples: z.array(z.string()),
  playerCount: z.number().int().nonnegative(),
  suggestedCanonical: z.string().nullable(),
  confidence: z.number().min(0).max(1),
});

export const RevealDistributionItemSchema = z.object({
  canonical: z.string().min(1),
  count: z.number().int().nonnegative(),
});

export const RevealPayloadSchema = z.object({
  questionId: z.string().min(1),
  yourRaw: z.string().nullable(),
  yourCanonical: z.string().nullable(),
  valid: z.boolean(),
  matchedCount: z.number().int().nonnegative(),
  validTotal: z.number().int().nonnegative(),
  points: z.number().int().nonnegative(),
  totalScore: z.number().int().nonnegative(),
  distribution: z.array(RevealDistributionItemSchema).max(10),
});

export const ValidationExampleSchema = z.object({
  answer: z.string(),
  valid: z.boolean(),
  explanation: z.string().optional(),
});

export const ValidationRulesSchema = z.object({
  instructions: z.string(),
  acceptanceCriteria: z.array(z.string()),
  rejectedExamples: z.array(z.string()),
  examples: z.array(ValidationExampleSchema),
});

export const QuestionSchema = z.object({
  id: z.string().min(1),
  gameId: z.string().min(1),
  position: z.number().int().nonnegative(),
  text: z.string().min(1),
  maxPoints: z.number().int().positive(),
  durationS: z.number().int().positive(),
  validationRules: ValidationRulesSchema,
  rubricVersion: z.number().int().positive(),
});

// HTTP API schemas (Part A8)

export const JoinBodySchema = z.object({
  code: z.string().trim().min(1),
  name: z.string().trim().min(JOIN_NAME_MIN).max(JOIN_NAME_MAX),
});
export type JoinBody = z.infer<typeof JoinBodySchema>;

export const JoinResponseSchema = z.object({
  token: z.string().min(1),
  playerId: z.string().min(1),
  name: z.string().min(JOIN_NAME_MIN).max(JOIN_NAME_MAX),
});
export type JoinResponse = z.infer<typeof JoinResponseSchema>;

export const HostLoginBodySchema = z.object({
  secret: z.string().min(1),
});
export type HostLoginBody = z.infer<typeof HostLoginBodySchema>;

export const HostLoginResponseSchema = z.object({
  token: z.string().min(1),
});
export type HostLoginResponse = z.infer<typeof HostLoginResponseSchema>;

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  redis: z.boolean(),
  db: z.boolean(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ApiErrorSchema = z.object({
  error: z.string().min(1),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

// Player socket schemas (Part A9)

export const AnswerSubmitSchema = z.object({
  questionId: z.string().min(1),
  text: z.string().trim().min(1).max(MAX_ANSWER_LEN),
});
export type AnswerSubmitPayload = z.infer<typeof AnswerSubmitSchema>;

export const SnapshotQuestionSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  maxPoints: z.number().int().positive(),
  endsAt: z.number().nullable(),
});

export const StateSnapshotSchema = z.object({
  state: RoundStateSchema,
  serverNow: z.number(),
  questionIndex: z.number().int().nonnegative(),
  totalQuestions: z.number().int().nonnegative(),
  question: SnapshotQuestionSchema.nullable(),
  paused: z.boolean(),
  remainingMs: z.number().nonnegative().nullable(),
  answered: z.boolean(),
  myAnswer: z.string().nullable(),
  myTotalScore: z.number().int().nonnegative(),
  reveal: RevealPayloadSchema.nullable(),
});
export type StateSnapshotPayload = z.infer<typeof StateSnapshotSchema>;

export const QuestionOpenSchema = z.object({
  questionId: z.string().min(1),
  text: z.string().min(1),
  maxPoints: z.number().int().positive(),
  endsAt: z.number(),
  serverNow: z.number(),
  index: z.number().int().nonnegative(),
  total: z.number().int().positive(),
});
export type QuestionOpenPayload = z.infer<typeof QuestionOpenSchema>;

export const AnswerAckReasonSchema = z.enum(['late', 'duplicate', 'invalid', 'closed']);
export type AnswerAckReason = z.infer<typeof AnswerAckReasonSchema>;

export const AnswerAckSchema = z.object({
  questionId: z.string().min(1),
  accepted: z.boolean(),
  reason: AnswerAckReasonSchema.optional(),
});
export type AnswerAckPayload = z.infer<typeof AnswerAckSchema>;

export const QuestionIdPayloadSchema = z.object({
  questionId: z.string().min(1),
});
export type RoundLockedPayload = z.infer<typeof QuestionIdPayloadSchema>;
export type RoundVerifyingPayload = z.infer<typeof QuestionIdPayloadSchema>;

export const LeaderboardUpdateSchema = z.object({
  top: z.array(LeaderboardEntrySchema).max(10),
  me: LeaderboardEntrySchema.nullable(),
});
export type LeaderboardUpdatePayload = z.infer<typeof LeaderboardUpdateSchema>;
export type GameFinishedPayload = z.infer<typeof LeaderboardUpdateSchema>;

export const ErrorFatalSchema = z.object({
  code: z.enum(['kicked', 'unauthorized']),
});
export type ErrorFatalPayload = z.infer<typeof ErrorFatalSchema>;

// Admin socket schemas (Part A9)

export const ReviewListSchema = z.object({
  questionId: z.string().min(1),
});
export type ReviewListPayload = z.infer<typeof ReviewListSchema>;

export const ReviewApproveSchema = z
  .object({
    questionId: z.string().min(1),
    normalized: z.string().min(1),
    answerId: z.string().min(1).optional(),
    newCanonical: z.string().trim().min(1).max(MAX_ANSWER_LEN).optional(),
  })
  .refine(
    (data) => (data.answerId !== undefined) !== (data.newCanonical !== undefined),
    { message: 'Provide exactly one of answerId or newCanonical' }
  );
export type ReviewApprovePayload = z.infer<typeof ReviewApproveSchema>;

export const ReviewRejectSchema = z.object({
  questionId: z.string().min(1),
  normalized: z.string().min(1),
});
export type ReviewRejectPayload = z.infer<typeof ReviewRejectSchema>;

export const AdminStateSchema = z.object({
  state: RoundStateSchema,
  questionIndex: z.number().int().nonnegative(),
  totalQuestions: z.number().int().nonnegative(),
  endsAt: z.number().nullable(),
  paused: z.boolean(),
  question: QuestionSchema.nullable(),
});
export type AdminStatePayload = z.infer<typeof AdminStateSchema>;

export const AdminCountsSchema = z.object({
  questionId: z.string().min(1),
  answered: z.number().int().nonnegative(),
  connected: z.number().int().nonnegative(),
});
export type AdminCountsPayload = z.infer<typeof AdminCountsSchema>;

export const AdminPendingSchema = z.object({
  questionId: z.string().min(1),
  count: z.number().int().nonnegative(),
});
export type AdminPendingPayload = z.infer<typeof AdminPendingSchema>;

export const AdminLeaderboardSchema = z.object({
  top: z.array(LeaderboardEntrySchema).max(20),
});
export type AdminLeaderboardPayload = z.infer<typeof AdminLeaderboardSchema>;

export const AdminAckSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
});

export const createAdminDataAckSchema = <T extends z.ZodTypeAny>(dataSchema: T) =>
  AdminAckSchema.extend({
    data: dataSchema.optional(),
  });

export const ReviewListAckSchema = createAdminDataAckSchema(z.array(PendingGroupSchema));
