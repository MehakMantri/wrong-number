// The shapes that travel through a run: a bot file becomes tests, a test becomes a call, a call becomes a report.

/** What a bot has saved so far on a call: { promise: { amount: 2000 } } */
export type Saved = Record<string, Record<string, unknown>>;
/** A list means any one of the values is right. */
export type Expected = string | number | (string | number)[];
export type Expect = Record<string, Record<string, Expected>>;
/** Question id to how sure the judge is that the answer is yes, from 0 to 1. */
export type Answers = Record<string, number>;

/** One way a caller makes life hard. The comments at the top of habits.ts explain the switches. */
export interface Habit {
  fails: string; about: string; speaker: string; pace: number; line: string; habit: string; write: string;
  advanced?: boolean; expert?: boolean; edge?: boolean;
  saves_nothing?: boolean; final_only?: boolean; first_reply?: boolean; calls_off?: boolean; greeting?: boolean;
  silent?: boolean; pause?: boolean; hold?: boolean; family?: boolean; switches?: boolean; save_fails?: boolean; cuts_in?: number;
  needs?: 'private' | 'cannot';
  check?: string; ask?: (test: Test) => string;
}

/** One test as people write it in a bot file. */
export interface Script {
  goal: string; opening: string; habit?: string; about?: string; en?: string; language?: string;
  then?: string | string[]; expect?: Expect;
}
export interface Bot {
  about: string; private?: string; cannot?: string; language?: string;
  saves?: Record<string, Record<string, string>>; tests?: Record<string, Script>;
}
/** A script joined with its caller, ready to run. */
export interface Test extends Habit {
  id: string; language: string; other: string; goal: string; opening: string; expect: Expect;
  then?: string | string[]; en?: string; private?: string; cannot?: string; max_wait?: number;
}

export interface Turn { who: 'agent' | 'caller'; start: number; text: string; saved?: Saved; heard?: string; wait?: number; en?: string }

/** Something the bot got wrong, before we know where in the call it goes. */
export interface Problem { check: string; field?: string; saved?: unknown; expected?: Expected | null }
export interface Failure extends Problem {
  at: number; line: number; caller_said: string | null; bot_heard: string | null; bot_said: string;
  broke_at: string | null; fix: string;
  extra?: string; extra_from?: string; also_saved?: unknown; waited?: number; fixed_later?: boolean;
}
export interface Verdict { result: 'PASSED' | 'FAILED' | 'INVALID'; failure: Failure | null; notes: string[]; saw_saved_data: boolean; why?: string }

/** One finished call. A call that crashed has an error and no verdict. */
export interface Report extends Partial<Verdict> {
  test: string; about: string; turns: Turn[];
  id?: string; goal?: string; line?: string; language?: string; answers?: Answers; error?: string;
}
