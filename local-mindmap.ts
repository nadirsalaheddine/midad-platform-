import type { MindBranch } from "@/lib/midad-storage";

const THEMES = ["olive", "ocean", "blush", "sky", "chocolate"] as const;

const STOP = new Set([
  "في", "من", "على", "إلى", "الى", "الي", "عن", "أن", "إن", "ان", "هذا", "هذه", "ذلك", "تلك",
  "التي", "الذي", "اللذان", "اللتان", "ما", "لا", "لم", "لن", "قد", "كان", "كانت", "كل", "كما",
  "أو", "او", "ثم", "بين", "مع", "هو", "هي", "هناك", "تم", "يتم", "عند", "بعد", "قبل", "حول",
  "خلال", "حيث", "إذا", "اذا", "لأن", "لان", "لكن", "بل", "حتى", "غير", "سوى", "فقط", "جدا",
  "أيضا", "ايضا", "نحو", "عبر", "ضمن", "لدى", "منذ", "أي", "أية", "بعض", "جميع", "أكثر", "اقل",
  "أقل", "دون", "ضد", "فوق", "تحت", "أمام", "خلف", "الدرس", "درس", "الطالب", "الطلاب", "يمكن",
  "لذلك", "وبالتالي", "مثلا", "مثال", "يجب", "ينبغي", "يعني", "وهي", "وهو", "وأن", "فإن", "بان",
  "عليها", "عليه", "فيها", "فيه", "بها", "به", "لها", "له", "منهم", "منها", "عنهم", "عنها",
  "ذلك", "هذه", "هذا", "تلك", "بينها", "بينهم", "عندما", "بينما", "لكنه", "ولكن", "وهو", "وهي",
  "أنّ", "إنّ", "الى", "إلي", "اليها", "إليها", "اليه", "إليه", "كانت", "يكون", "تكون", "هناك",
  "هنا", "ذلك", "اول", "أول", "ثاني", "ثانيا", "اولا", "أولا",
]);

function displayWord(word: string): string {
  if (
    (word.startsWith("وال") || word.startsWith("بال") || word.startsWith("فال") || word.startsWith("كال")) &&
    word.length > 5
  ) {
    return word.slice(1);
  }
  if (word.startsWith("لل") && word.length > 5) return `ال${word.slice(2)}`;
  return word;
}

function bare(word: string): string {
  return word.replace(/[\u064B-\u0652\u0670\u0640]/g, "");
}

function findWord(hay: string, needle: string): number {
  let from = 0;
  const arabic = /[\u0600-\u06FFA-Za-z0-9]/;
  while (from < hay.length) {
    const index = hay.indexOf(needle, from);
    if (index < 0) return -1;
    const before = index > 0 ? hay[index - 1] : "";
    const after = hay[index + needle.length] ?? "";
    if (!arabic.test(before) && !arabic.test(after)) return index;
    from = index + needle.length;
  }
  return -1;
}

function tokens(text: string): string[] {
  return text.match(/[\u0600-\u06FF]{3,}|[A-Za-z][A-Za-z0-9+\-]{2,}/g) ?? [];
}

function keywordRank(text: string): string[] {
  const freq = new Map<string, { count: number; sample: string }>();
  for (const token of tokens(text)) {
    const key = bare(token);
    if (key.length < 3 || STOP.has(key)) continue;
    const current = freq.get(key);
    if (current) current.count += 1;
    else freq.set(key, { count: 1, sample: token });
  }
  return [...freq.entries()]
    .sort((a, b) => b[1].count - a[1].count || b[1].sample.length - a[1].sample.length)
    .map((entry) => entry[1].sample);
}

function emphasize(sentence: string, preferred: string[]): string {
  const found: { start: number; end: number; word: string }[] = [];
  for (const word of preferred) {
    if (bare(word).length < 3 || STOP.has(bare(word))) continue;
    const start = findWord(sentence, word);
    if (start < 0) continue;
    const end = start + word.length;
    if (found.some((item) => !(end <= item.start || start >= item.end))) continue;
    found.push({ start, end, word });
    if (found.length >= 2) break;
  }
  if (!found.length) {
    const local = tokens(sentence)
      .filter((word) => !STOP.has(bare(word)) && bare(word).length >= 4)
      .sort((a, b) => b.length - a.length);
    const pick = local[0];
    if (!pick) return sentence;
    const start = findWord(sentence, pick);
    if (start < 0) return sentence;
    return `${sentence.slice(0, start)}[[${pick}]]${sentence.slice(start + pick.length)}`;
  }
  found.sort((a, b) => b.start - a.start);
  let out = sentence;
  for (const item of found) {
    out = `${out.slice(0, item.start)}[[${item.word}]]${out.slice(item.end)}`;
  }
  return out;
}

function sentencesOf(block: string): string[] {
  return block
    .split(/\n+|(?<=[.!؟؛])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 8);
}

function applyInstruction(sentences: string[], instruction: string): string[] {
  let list = sentences;
  if (/أمثل|الامثل|الأمثل|مثال/.test(instruction) && /احذف|بدون|تجاهل|اختصر|فقط/.test(instruction)) {
    const filtered = list.filter((sentence) => !/مثال|مثلا|على سبيل/.test(sentence));
    if (filtered.length >= 1) list = filtered;
  }
  if (/تعريف|التعاريف|مختصر/.test(instruction)) {
    const defs = list.filter((sentence) => /هو |هي |يُعرف|يعرف|تعني|عبارة عن|يقصد/.test(sentence));
    if (defs.length >= 1) list = defs;
  }
  return list;
}

function headingFrom(text: string, keywords: string[]): string {
  const nice = keywords.map(displayWord);
  if (nice.length >= 2) return `${nice[0]} و${nice[1]}`;
  if (nice[0]) return nice[0];
  const words = text.split(/\s+/).slice(0, 4).join(" ");
  return words || "محور الدرس";
}

export type LocalMap = {
  title: string;
  summaryNote: string;
  branches: MindBranch[];
};

export function buildLocalMindMap(rawText: string, instruction: string): LocalMap | null {
  const text = rawText.replace(/\u0000/g, "").trim().slice(0, 10_000);
  if (text.length < 8) return null;

  const lines = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  let title = "ملخص الدرس";
  let body = text;
  if (lines.length >= 2 && lines[0].length <= 60) {
    title = lines[0].replace(/[.!؟:\s]+$/g, "");
    body = lines.slice(1).join("\n");
  }

  const paragraphs = body
    .split(/\n{2,}|\n+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 8);

  let sentencePool = applyInstruction(
    (paragraphs.length ? paragraphs : [body]).flatMap(sentencesOf),
    instruction,
  );
  if (!sentencePool.length) sentencePool = [text.slice(0, 280)];

  const globalKeywords = keywordRank(`${title}\n${sentencePool.join("\n")}`);

  type Group = { text: string; points: string[] };
  let groups: Group[] = [];

  if (paragraphs.length >= 3) {
    groups = paragraphs.slice(0, 6).map((paragraph) => ({
      text: paragraph,
      points: applyInstruction(sentencesOf(paragraph), instruction).slice(0, 4),
    }));
    groups = groups.filter((group) => group.points.length > 0);
  }

  if (groups.length < 2) {
    const size = 2;
    groups = [];
    for (let index = 0; index < sentencePool.length && groups.length < 6; index += size) {
      const points = sentencePool.slice(index, index + size);
      groups.push({ text: points.join(" "), points });
    }
  }

  if (!groups.length) return null;

  const branches: MindBranch[] = groups.slice(0, 6).map((group, index) => {
    const localKeywords = keywordRank(group.text);
    const keywords = localKeywords.length ? localKeywords : globalKeywords;
    const focusWord = displayWord(keywords[0] ?? "هذا المحور");
    return {
      heading: headingFrom(group.text, keywords).slice(0, 80),
      colorTheme: THEMES[index % THEMES.length],
      points: group.points.map((point) => emphasize(point, keywords.concat(globalKeywords))),
      focusTip: `احفظ مصطلح [[${focusWord}]] واربطه بباقي نقاط هذا الفرع قبل الامتحان.`,
    };
  });

  const plain = sentencePool
    .slice(0, 2)
    .join(" ")
    .replace(/\s+/g, " ");
  const summaryNote = plain.length > 180 ? `${plain.slice(0, 177)}…` : plain;

  return {
    title: title || "ملخص الدرس",
    summaryNote: summaryNote || "خلاصة مرتبة من نص الدرس كما كتبته.",
    branches,
  };
}
