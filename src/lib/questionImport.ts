import * as XLSX from 'xlsx';
import { isQuestionAutoGradable } from './grading';
import type {
  ClassGroup,
  CorrectAnswerPayload,
  QuestionOption,
  QuestionType,
  Subject,
} from '../types/database';

export interface RawImportRow {
  subject_code?: string;
  class_name?: string;
  question_type?: string;
  prompt?: string;
  option_a?: string;
  option_b?: string;
  option_c?: string;
  option_d?: string;
  option_e?: string;
  option_f?: string;
  correct_answer?: string;
  marks?: string | number;
  difficulty?: string;
  allow_file_upload?: string | boolean;
  explanation?: string;
  case_sensitive?: string | boolean;
  auto_mark?: string | boolean;
}

export interface ValidatedQuestionInsert {
  subject_id: string;
  class_id: string | null;
  question_type: QuestionType;
  prompt: string;
  options: QuestionOption[];
  correct_answer: CorrectAnswerPayload;
  explanation: string;
  marks: number;
  difficulty: 'easy' | 'medium' | 'hard';
  allow_file_upload: boolean;
}

export interface ParsedImportResult {
  validRows: {
    rowNumber: number;
    payload: ValidatedQuestionInsert;
    previewSubject: string;
    previewAnswer: string;
    isAutoMarked: boolean;
  }[];
  errors: { rowNumber: number; message: string }[];
}

const VALID_TYPES = new Set<QuestionType>([
  'mcq',
  'true_false',
  'fill_blank',
  'multi_select',
  'short_answer',
  'theory',
]);

const TYPE_ALIASES: Record<string, QuestionType> = {
  mcq: 'mcq',
  objective: 'mcq',
  obj: 'mcq',
  multiple_choice: 'mcq',
  'multiple choice': 'mcq',
  single_choice: 'mcq',
  'single choice': 'mcq',
  true_false: 'true_false',
  'true/false': 'true_false',
  'true false': 'true_false',
  tf: 'true_false',
  't/f': 'true_false',
  boolean: 'true_false',
  fill_blank: 'fill_blank',
  fill_in_blank: 'fill_blank',
  'fill in the blank': 'fill_blank',
  fill_in_the_blank: 'fill_blank',
  fill_in_the_gap: 'fill_blank',
  'fill in the gap': 'fill_blank',
  gap: 'fill_blank',
  cloze: 'fill_blank',
  multi_select: 'multi_select',
  multiple_select: 'multi_select',
  'multiple select': 'multi_select',
  'multi-select': 'multi_select',
  checkbox: 'multi_select',
  short_answer: 'short_answer',
  'short answer': 'short_answer',
  'short-answer': 'short_answer',
  theory: 'theory',
  essay: 'theory',
  long_theory: 'theory',
  'long theory': 'theory',
  subjective: 'theory',
};

const HEADER_ALIASES: Record<string, keyof RawImportRow> = {
  subject_code: 'subject_code',
  subject: 'subject_code',
  course_code: 'subject_code',
  course: 'subject_code',
  class_name: 'class_name',
  class: 'class_name',
  cohort: 'class_name',
  question_type: 'question_type',
  type: 'question_type',
  qtype: 'question_type',
  format: 'question_type',
  prompt: 'prompt',
  question: 'prompt',
  question_text: 'prompt',
  question_prompt: 'prompt',
  option_a: 'option_a',
  a: 'option_a',
  opt_a: 'option_a',
  choice_a: 'option_a',
  option_b: 'option_b',
  b: 'option_b',
  opt_b: 'option_b',
  choice_b: 'option_b',
  option_c: 'option_c',
  c: 'option_c',
  opt_c: 'option_c',
  choice_c: 'option_c',
  option_d: 'option_d',
  d: 'option_d',
  opt_d: 'option_d',
  choice_d: 'option_d',
  option_e: 'option_e',
  e: 'option_e',
  opt_e: 'option_e',
  choice_e: 'option_e',
  option_f: 'option_f',
  f: 'option_f',
  opt_f: 'option_f',
  choice_f: 'option_f',
  correct_answer: 'correct_answer',
  answer: 'correct_answer',
  correct: 'correct_answer',
  correct_option: 'correct_answer',
  correct_options: 'correct_answer',
  accepted_answers: 'correct_answer',
  key: 'correct_answer',
  ans: 'correct_answer',
  marks: 'marks',
  mark: 'marks',
  score: 'marks',
  points: 'marks',
  difficulty: 'difficulty',
  level: 'difficulty',
  allow_file_upload: 'allow_file_upload',
  file_upload: 'allow_file_upload',
  upload: 'allow_file_upload',
  explanation: 'explanation',
  solution: 'explanation',
  note: 'explanation',
  notes: 'explanation',
  case_sensitive: 'case_sensitive',
  case: 'case_sensitive',
  auto_mark: 'auto_mark',
};

function parseBool(val: unknown, fallback = false): boolean {
  if (typeof val === 'boolean') return val;
  const s = String(val ?? '').trim().toLowerCase();
  if (['true', 'yes', '1', 'y'].includes(s)) return true;
  if (['false', 'no', '0', 'n'].includes(s)) return false;
  return fallback;
}

export function normalizeRawImportRow(raw: Record<string, unknown>): RawImportRow {
  const normalized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const cleanKey = key
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_');
    const mappedKey = HEADER_ALIASES[cleanKey] ?? HEADER_ALIASES[key.trim().toLowerCase()];
    if (mappedKey) {
      // Preserve existing non-empty value if duplicate alias column exists
      if (normalized[mappedKey] === undefined || normalized[mappedKey] === '') {
        normalized[mappedKey] = value;
      }
    }
  }
  return normalized as RawImportRow;
}

function resolveOptionId(token: string, options: QuestionOption[]): string | null {
  const trimmed = token.trim();
  if (!trimmed) return null;

  const lower = trimmed
    .toLowerCase()
    .replace(/^option\s+/i, '')
    .replace(/^opt[_\s]*/i, '')
    .replace(/^[([]?([a-f])[)\].:]?$/i, '$1');

  if (options.some((o) => o.id === lower)) {
    return lower;
  }

  // Numeric 1..6 -> a..f
  const numIdx = Number(lower);
  if (Number.isInteger(numIdx) && numIdx >= 1 && numIdx <= 6) {
    const letter = String.fromCharCode(96 + numIdx);
    if (options.some((o) => o.id === letter)) {
      return letter;
    }
  }

  // Match option text verbatim (case-insensitive)
  const byText = options.find((o) => o.text.trim().toLowerCase() === trimmed.toLowerCase());
  return byText ? byText.id : null;
}

function formatPreviewAnswer(
  qType: QuestionType,
  options: QuestionOption[],
  correctAnswer: CorrectAnswerPayload,
): string {
  if (qType === 'mcq') {
    const opt = options.find((o) => o.id === correctAnswer.optionId);
    return opt ? `${opt.id.toUpperCase()}. ${opt.text}` : String(correctAnswer.optionId ?? '');
  }
  if (qType === 'multi_select') {
    const ids = correctAnswer.optionIds ?? [];
    return ids
      .map((id) => {
        const opt = options.find((o) => o.id === id);
        return opt ? `${opt.id.toUpperCase()}. ${opt.text}` : id.toUpperCase();
      })
      .join(', ');
  }
  if (qType === 'true_false') {
    return correctAnswer.optionId === 'false' ? 'False' : 'True';
  }
  if (correctAnswer.acceptedAnswers?.length) {
    return correctAnswer.acceptedAnswers.join(' | ');
  }
  return correctAnswer.rubric ? `Rubric: ${correctAnswer.rubric}` : 'Manual (Theory)';
}

export function validateQuestionImportRows(
  rows: RawImportRow[],
  subjects: Subject[],
  classes: ClassGroup[],
  defaultSubjectId?: string,
): ParsedImportResult {
  const subjectByCode = new Map<string, Subject>();
  const subjectByName = new Map<string, Subject>();
  for (const s of subjects) {
    subjectByCode.set(s.code.trim().toUpperCase(), s);
    subjectByName.set(s.name.trim().toLowerCase(), s);
  }

  const classByName = new Map<string, ClassGroup>();
  for (const c of classes) {
    classByName.set(c.name.trim().toLowerCase(), c);
  }

  const validRows: ParsedImportResult['validRows'] = [];
  const errors: ParsedImportResult['errors'] = [];

  rows.forEach((rawInput, idx) => {
    const raw = normalizeRawImportRow(rawInput as Record<string, unknown>);
    const rowNumber = idx + 2; // 1-based + header row
    const prompt = String(raw.prompt ?? '').trim();

    if (!prompt) {
      errors.push({ rowNumber, message: 'Missing question prompt.' });
      return;
    }

    const rawTypeStr = String(raw.question_type ?? '').trim().toLowerCase();
    const rawCorrect = String(raw.correct_answer ?? '').trim();
    const hasAtLeastTwoOptions =
      [raw.option_a, raw.option_b, raw.option_c, raw.option_d, raw.option_e, raw.option_f].filter(
        (v) => String(v ?? '').trim().length > 0,
      ).length >= 2;

    let qType: QuestionType | undefined;
    if (!rawTypeStr) {
      if (hasAtLeastTwoOptions) {
        qType = rawCorrect.includes(',') || rawCorrect.includes(';') ? 'multi_select' : 'mcq';
      } else if (['true', 'false'].includes(rawCorrect.toLowerCase())) {
        qType = 'true_false';
      }
    } else {
      qType = TYPE_ALIASES[rawTypeStr] ?? (VALID_TYPES.has(rawTypeStr as QuestionType) ? (rawTypeStr as QuestionType) : undefined);
    }

    if (!qType || !VALID_TYPES.has(qType)) {
      errors.push({
        rowNumber,
        message: `Invalid question_type "${raw.question_type ?? ''}". Must be one of: mcq, true_false, fill_blank, multi_select, short_answer, theory.`,
      });
      return;
    }

    const subjKey = String(raw.subject_code ?? '').trim();
    const matchedSubject =
      subjectByCode.get(subjKey.toUpperCase()) ??
      subjectByName.get(subjKey.toLowerCase()) ??
      subjects.find((s) => s.id === defaultSubjectId);

    if (!matchedSubject) {
      errors.push({
        rowNumber,
        message: `Subject "${subjKey || '(empty)'}" not found and no fallback subject selected.`,
      });
      return;
    }

    const classKey = String(raw.class_name ?? '').trim().toLowerCase();
    let matchedClassId: string | null = null;
    if (classKey) {
      const cls = classByName.get(classKey);
      if (!cls) {
        errors.push({ rowNumber, message: `Class "${raw.class_name}" does not exist.` });
        return;
      }
      matchedClassId = cls.id;
    }

    const rawMarks = raw.marks === '' || raw.marks === undefined ? 1 : raw.marks;
    const marksNum = Number(rawMarks);
    if (!Number.isFinite(marksNum) || marksNum <= 0) {
      errors.push({ rowNumber, message: `Invalid marks "${raw.marks}". Must be > 0.` });
      return;
    }

    const diffRaw = String(raw.difficulty ?? 'medium').trim().toLowerCase();
    const difficulty: 'easy' | 'medium' | 'hard' =
      diffRaw === 'easy' || diffRaw === 'hard' ? diffRaw : 'medium';

    let options: QuestionOption[] = [];
    let correctAnswer: CorrectAnswerPayload = {};

    if (qType === 'mcq' || qType === 'multi_select') {
      const candidates: QuestionOption[] = [
        { id: 'a', text: String(raw.option_a ?? '').trim() },
        { id: 'b', text: String(raw.option_b ?? '').trim() },
        { id: 'c', text: String(raw.option_c ?? '').trim() },
        { id: 'd', text: String(raw.option_d ?? '').trim() },
        { id: 'e', text: String(raw.option_e ?? '').trim() },
        { id: 'f', text: String(raw.option_f ?? '').trim() },
      ].filter((o) => o.text.length > 0);

      if (candidates.length < 2) {
        errors.push({
          rowNumber,
          message: `${qType} requires at least 2 non-empty options (option_a, option_b, ...).`,
        });
        return;
      }
      options = candidates;

      if (qType === 'mcq') {
        const resolvedId = resolveOptionId(rawCorrect, options);
        if (!resolvedId) {
          errors.push({
            rowNumber,
            message: `MCQ correct_answer "${rawCorrect}" must match a provided option letter (a-f) or option text.`,
          });
          return;
        }
        correctAnswer = { optionId: resolvedId };
      } else {
        const tokens = rawCorrect
          .split(/[,;|]/)
          .map((s) => s.trim())
          .filter(Boolean);
        const resolvedIds = tokens
          .map((t) => resolveOptionId(t, options))
          .filter((id): id is string => Boolean(id));
        if (resolvedIds.length === 0 || resolvedIds.length !== tokens.length) {
          errors.push({
            rowNumber,
            message: `multi_select correct_answer "${rawCorrect}" must list valid option letters like "a,c".`,
          });
          return;
        }
        correctAnswer = { optionIds: Array.from(new Set(resolvedIds)) };
      }
    } else if (qType === 'true_false') {
      options = [
        { id: 'true', text: 'True' },
        { id: 'false', text: 'False' },
      ];
      const norm = rawCorrect.toLowerCase();
      if (['true', 't', 'yes', '1'].includes(norm)) {
        correctAnswer = { optionId: 'true' };
      } else if (['false', 'f', 'no', '0'].includes(norm)) {
        correctAnswer = { optionId: 'false' };
      } else {
        errors.push({
          rowNumber,
          message: `true_false correct_answer "${rawCorrect}" must be "true" or "false".`,
        });
        return;
      }
    } else if (qType === 'fill_blank') {
      const accepted = rawCorrect
        .split(/[,;|]/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (accepted.length === 0) {
        errors.push({
          rowNumber,
          message: 'fill_blank requires at least one accepted answer in correct_answer.',
        });
        return;
      }
      correctAnswer = {
        acceptedAnswers: accepted,
        caseSensitive: parseBool(raw.case_sensitive, false),
      };
    } else if (qType === 'short_answer' && parseBool(raw.auto_mark, false)) {
      const accepted = rawCorrect
        .split(/[,;|]/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (accepted.length === 0) {
        errors.push({
          rowNumber,
          message: 'Auto-marked short_answer requires accepted answers in correct_answer.',
        });
        return;
      }
      correctAnswer = {
        acceptedAnswers: accepted,
        caseSensitive: parseBool(raw.case_sensitive, false),
      };
    } else {
      // short_answer (rubric) / theory (manual marking)
      correctAnswer = { rubric: rawCorrect };
    }

    const autoMarked = isQuestionAutoGradable(qType, correctAnswer);

    validRows.push({
      rowNumber,
      previewSubject: matchedSubject.code,
      previewAnswer: formatPreviewAnswer(qType, options, correctAnswer),
      isAutoMarked: autoMarked,
      payload: {
        subject_id: matchedSubject.id,
        class_id: matchedClassId,
        question_type: qType,
        prompt,
        options,
        correct_answer: correctAnswer,
        explanation: String(raw.explanation ?? '').trim(),
        marks: marksNum,
        difficulty,
        allow_file_upload: qType === 'theory' ? parseBool(raw.allow_file_upload, true) : false,
      },
    });
  });

  return { validRows, errors };
}

/**
 * Parses bulky pasted text questions into RawImportRow objects.
 * Supports numbered blocks like:
 *   1. Question prompt?
 *   A. Option 1
 *   B. Option 2 *
 *   C. Option 3
 *   D. Option 4
 *   Answer: B
 *   Marks: 2
 */
export function parseBulkQuestionText(input: string): RawImportRow[] {
  const normalizedText = input.replace(/\r\n/g, '\n').trim();
  if (!normalizedText) return [];

  // Split into question blocks either by blank lines or by leading question number when separated
  const lines = normalizedText.split('\n');
  const blocks: string[][] = [];
  let current: string[] = [];

  const isQuestionStart = (line: string) =>
    /^(?:Q\s*\d+[.):]|\d+[.)]|Question\s+\d+[.:])\s+\S/i.test(line.trim());

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (current.length > 0) {
        blocks.push(current);
        current = [];
      }
      continue;
    }

    if (current.length > 0 && isQuestionStart(trimmed)) {
      // Start a new block if the current block already looks complete (has options or answer or metadata)
      const hasBody = current.some((l) =>
        /^(?:[*•-]?\s*[([]?[A-Fa-f][)\].:]\s+|\s*(?:answer|ans|correct|key|type|marks?)\s*:)/i.test(
          l.trim(),
        ),
      );
      if (hasBody) {
        blocks.push(current);
        current = [];
      }
    }

    current.push(rawLine);
  }
  if (current.length > 0) {
    blocks.push(current);
  }

  return blocks.map((blockLines) => {
    const row: RawImportRow = {};
    const promptLines: string[] = [];
    const starredOptions: string[] = [];

    for (const line of blockLines) {
      const trimmed = line.trim();

      // Metadata lines
      const metaMatch = trimmed.match(
        /^(answer|ans|correct\s*answer|correct|key|type|question\s*type|marks?|points?|subject|subject\s*code|class|difficulty|explanation|solution|upload|allow_file_upload|auto_mark)\s*:\s*(.+)$/i,
      );
      if (metaMatch) {
        const key = metaMatch[1].toLowerCase().replace(/\s+/g, '_');
        const val = metaMatch[2].trim();
        if (['answer', 'ans', 'correct_answer', 'correct', 'key'].includes(key)) {
          row.correct_answer = val;
        } else if (key === 'type' || key === 'question_type') {
          row.question_type = val;
        } else if (key === 'mark' || key === 'marks' || key === 'point' || key === 'points') {
          row.marks = val;
        } else if (key === 'subject' || key === 'subject_code') {
          row.subject_code = val;
        } else if (key === 'class') {
          row.class_name = val;
        } else if (key === 'difficulty') {
          row.difficulty = val;
        } else if (key === 'explanation' || key === 'solution') {
          row.explanation = val;
        } else if (key === 'upload' || key === 'allow_file_upload') {
          row.allow_file_upload = val;
        } else if (key === 'auto_mark') {
          row.auto_mark = val;
        }
        continue;
      }

      // Option lines: A. text, (A) text, *A. text, A) text
      const optMatch = trimmed.match(/^(\*)?\s*[([]?([A-Fa-f])[)\].:]\s+(.+)$/);
      if (optMatch) {
        const leadingStar = Boolean(optMatch[1]);
        const letter = optMatch[2].toLowerCase() as 'a' | 'b' | 'c' | 'd' | 'e' | 'f';
        let text = optMatch[3].trim();
        const trailingCorrect = /\s*(?:\*|\[correct\]|\(correct\))$/i.test(text);
        if (trailingCorrect) {
          text = text.replace(/\s*(?:\*|\[correct\]|\(correct\))$/i, '').trim();
        }
        if (leadingStar || trailingCorrect) {
          starredOptions.push(letter);
        }
        row[`option_${letter}`] = text;
        continue;
      }

      // Otherwise part of prompt; strip leading numbering on first prompt line
      const cleanedPromptLine =
        promptLines.length === 0
          ? trimmed.replace(/^(?:Q\s*\d+[.):]\s*|\d+[.)]\s*|Question\s+\d+[.:]\s*)/i, '')
          : trimmed;
      promptLines.push(cleanedPromptLine);
    }

    row.prompt = promptLines.join('\n').trim();
    if (!row.correct_answer && starredOptions.length > 0) {
      row.correct_answer = starredOptions.join(',');
    }
    if (!row.question_type) {
      const hasOpts = Boolean(row.option_a && row.option_b);
      if (hasOpts) {
        row.question_type =
          starredOptions.length > 1 || (row.correct_answer ?? '').includes(',')
            ? 'multi_select'
            : 'mcq';
      } else if (['true', 'false'].includes((row.correct_answer ?? '').trim().toLowerCase())) {
        row.question_type = 'true_false';
      } else {
        row.question_type = 'theory';
      }
    }

    return row;
  });
}

export async function parseQuestionFile(file: File): Promise<RawImportRow[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.json')) {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) {
      throw new Error('JSON file must contain an array of question objects.');
    }
    return parsed as RawImportRow[];
  }

  if (name.endsWith('.txt')) {
    const text = await file.text();
    return parseBulkQuestionText(text);
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Spreadsheet contains no sheets.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  return XLSX.utils.sheet_to_json<RawImportRow>(sheet, { defval: '' });
}

export function downloadQuestionImportTemplate(format: 'xlsx' | 'csv' = 'xlsx') {
  const sampleRows: RawImportRow[] = [
    {
      subject_code: 'MTH-101',
      class_name: '',
      question_type: 'mcq',
      prompt: 'Solve for x: 2x + 6 = 14',
      option_a: '2',
      option_b: '4',
      option_c: '6',
      option_d: '8',
      correct_answer: 'b',
      marks: 2,
      difficulty: 'easy',
      allow_file_upload: false,
      explanation: '2x = 8, therefore x = 4.',
      case_sensitive: false,
    },
    {
      subject_code: 'PHY-101',
      class_name: '',
      question_type: 'true_false',
      prompt: 'Velocity is a scalar quantity.',
      option_a: '',
      option_b: '',
      option_c: '',
      option_d: '',
      correct_answer: 'false',
      marks: 1,
      difficulty: 'easy',
      allow_file_upload: false,
      explanation: 'Velocity has both magnitude and direction, so it is a vector.',
      case_sensitive: false,
    },
    {
      subject_code: 'CSC-101',
      class_name: '',
      question_type: 'fill_blank',
      prompt: 'The protocol used to transfer web pages securely over TLS is ______.',
      option_a: '',
      option_b: '',
      option_c: '',
      option_d: '',
      correct_answer: 'HTTPS,https',
      marks: 2,
      difficulty: 'easy',
      allow_file_upload: false,
      explanation: 'HTTPS adds TLS encryption over HTTP.',
      case_sensitive: false,
    },
    {
      subject_code: 'CSC-101',
      class_name: '',
      question_type: 'multi_select',
      prompt: 'Which of the following are relational databases? (Select all that apply)',
      option_a: 'PostgreSQL',
      option_b: 'Redis',
      option_c: 'MySQL',
      option_d: 'MongoDB',
      correct_answer: 'a,c',
      marks: 3,
      difficulty: 'medium',
      allow_file_upload: false,
      explanation: 'PostgreSQL and MySQL are relational RDBMS.',
      case_sensitive: false,
    },
    {
      subject_code: 'PHY-101',
      class_name: '',
      question_type: 'short_answer',
      prompt: 'Define Ohm’s Law and state its equation.',
      option_a: '',
      option_b: '',
      option_c: '',
      option_d: '',
      correct_answer: 'Current through a conductor is proportional to potential difference at constant temperature (V = IR).',
      marks: 3,
      difficulty: 'medium',
      allow_file_upload: false,
      explanation: '',
      case_sensitive: false,
    },
    {
      subject_code: 'MTH-101',
      class_name: '',
      question_type: 'theory',
      prompt: 'Prove that the sum of angles in a triangle equals 180 degrees. Type your proof or upload a PDF/Word diagram.',
      option_a: '',
      option_b: '',
      option_c: '',
      option_d: '',
      correct_answer: 'Draw parallel line through vertex (4m), alternate interior angles (4m), straight line sum = 180 (2m).',
      marks: 10,
      difficulty: 'hard',
      allow_file_upload: true,
      explanation: '',
      case_sensitive: false,
    },
  ];

  const ws = XLSX.utils.json_to_sheet(sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Questions Template');
  if (format === 'csv') {
    XLSX.writeFile(wb, 'nextgen-biochemists-questions-template.csv', { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, 'nextgen-biochemists-questions-template.xlsx');
  }
}
