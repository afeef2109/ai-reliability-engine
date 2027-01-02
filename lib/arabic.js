/* What the checks need to read Arabic as well as English. */

const MARKS = /[\u064B-\u0652\u0670\u0640]/g; // vowel marks and the stretching line

/** Arabic and Persian digits as 0-9, one character for one character. */
export const digits = (text) =>
  text.replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x0660).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x06f0).replaceAll("٫", ".").replaceAll("٬", ",");

export const noMarks = (text) => text.replace(MARKS, "");

/** One spelling for letters that people write in more than one way. For comparing, not for showing. */
export const plainLetters = (text) => noMarks(text).replace(/[أإآٱ]/g, "ا").replaceAll("ى", "ي").replaceAll("ة", "ه");

/** True when a text is mostly Arabic. */
export const isArabic = (text) => (text.match(/\p{Script=Arabic}/gu) || []).length > (text.match(/[a-z]/gi) || []).length;

// "the", with or without "and", "in", "for" or "like" before it
export const noThe = (word) => word.replace(/^(?:[وف]?(?:[بك]?ال|لل))(?=\p{L}{3})/u, "");

const UNITS = ["ثلاث", "اربع", "خمس", "ست", "سبع", "ثمان", "تسع"];
const WORDS = new Map([
  ...UNITS.flatMap((w, i) => [[w, i + 3], [`${w}ه`, i + 3], [`${w}ون`, (i + 3) * 10], [`${w}ين`, (i + 3) * 10]]),
  ["ثماني", 8], ["ثمانيه", 8], ["عشر", 10], ["عشره", 10], ["عشرون", 20], ["عشرين", 20]
]);

/** The numbers written as words, from a text that went through plainLetters. */
export const numberWords = (text) =>
  (text.match(/\p{Script=Arabic}+/gu) || []).map((w) => WORDS.get(w) ?? WORDS.get(w.replace(/^[وفبلك]/, ""))).filter((n) => n !== undefined);

/** What a user reads next to an answer, in the answer's own language. */
const SAY = {
  unconfirmed: ["We could not confirm this.", "لم نتمكن من تأكيد ذلك."],
  old: ["This may be out of date.", "قد تكون هذه المعلومة قديمة."],
  none: ["I can't give a verified answer to that.", "لا يمكنني تقديم إجابة مؤكدة عن ذلك."],
  noSource: ["I can't confirm this against a current source right now.", "لا يمكنني تأكيد ذلك من مصدر حديث الآن."]
};
export const say = (key, text) => SAY[key][isArabic(text) ? 1 : 0];
