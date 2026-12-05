/**
 * Who the page speaks to. Normally the left team is "you" and the right team "them". When someone views a
 * matchup they are not in (spectator), both sides are named instead: "Kyle leads by 4", "Sam's bench".
 * Plain data crosses to client components; `voice()` turns it into wording helpers on either side.
 */
export interface VoiceData {
  spectator: boolean;
  /** Short names for each side, used only when spectating. */
  me: string;
  them: string;
}

export type Who = "me" | "them";

export interface Voice {
  spectator: boolean;
  /** Sentence subject, capitalised: "You" / "They" / "Kyle". */
  Subj(w: Who): string;
  /** Subject mid-sentence: "you" / "they" / "Kyle". */
  subj(w: Who): string;
  /** Object: "you" / "them" / "Kyle". */
  obj(w: Who): string;
  /** Possessive: "your" / "their" / "Kyle's". */
  poss(w: Who): string;
  Poss(w: Who): string;
  /** Standalone possessive: "yours" / "theirs" / "Kyle's". */
  own(w: Who): string;
  /** Subject + verb, capitalised: "You win" / "They win" / "Kyle wins". */
  Does(w: Who, base: string, third: string): string;
  does(w: Who, base: string, third: string): string;
  /** Side tag in the hero: "You" / "Opponent" / "Kyle". */
  tag(w: Who): string;
  /** Short side tag where space is tight: "You" / "Opp" / "Kyle". */
  shortTag(w: Who): string;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function voice(d?: VoiceData | null): Voice {
  if (d?.spectator) {
    const n = (w: Who) => (w === "me" ? d.me : d.them);
    const p = (w: Who) => `${n(w)}’s`;
    return {
      spectator: true,
      Subj: n, subj: n, obj: n, poss: p, Poss: p, own: p,
      Does: (w, _b, t) => `${n(w)} ${t}`,
      does: (w, _b, t) => `${n(w)} ${t}`,
      tag: n, shortTag: n,
    };
  }
  const subj = (w: Who) => (w === "me" ? "you" : "they");
  const poss = (w: Who) => (w === "me" ? "your" : "their");
  return {
    spectator: false,
    Subj: (w) => cap(subj(w)),
    subj,
    obj: (w) => (w === "me" ? "you" : "them"),
    poss,
    Poss: (w) => cap(poss(w)),
    own: (w) => (w === "me" ? "yours" : "theirs"),
    Does: (w, b) => `${cap(subj(w))} ${b}`,
    does: (w, b) => `${subj(w)} ${b}`,
    tag: (w) => (w === "me" ? "You" : "Opponent"),
    shortTag: (w) => (w === "me" ? "You" : "Opp"),
  };
}

/** Short names for the two sides: managers' first names, or team names if those clash. */
export function spectatorVoice(me: { managerName: string; teamName: string }, them: { managerName: string; teamName: string }): VoiceData {
  const first = (s: string) => s.trim().split(/\s+/)[0] || s;
  const a = first(me.managerName), b = first(them.managerName);
  return a.toLowerCase() === b.toLowerCase()
    ? { spectator: true, me: me.teamName, them: them.teamName }
    : { spectator: true, me: a, them: b };
}
