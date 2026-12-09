import * as XLSX from 'xlsx';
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
  correct_answer?: string;
  marks?: string | number;
  difficulty?: string;
  allow_file_upload?: string | boolean;
  explanation?: string;
  case_sensitive?: string | boolean;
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
  validRows: { rowNumber: number; payload: ValidatedQuestionInsert; previewSubject: string }[];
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

function parseBool(val: unknown, fallback = false): boolean {
  if (typeof val === 'boolean') return val;
  const s = String(val ?? '').trim().toLowerCase();
  if (['true', 'yes', '1', 'y'].includes(s)) return true;
  if (['false', 'no', '0', 'n'].includes(s)) return false;
  return fallback;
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

  rows.forEach((raw, idx) => {
    const rowNumber = idx + 2; // 1-based + header row
    const qType = String(raw.question_type ?? '').trim().toLowerCase() as QuestionType;
    const prompt = String(raw.prompt ?? '').trim();

    if (!prompt) {
      errors.push({ rowNumber, message: 'Missing question prompt.' });
      return;
    }

    if (!VALID_TYPES.has(qType)) {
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

    const marksNum = Number(raw.marks ?? 1);
    if (!Number.isFinite(marksNum) || marksNum <= 0) {
      errors.push({ rowNumber, message: `Invalid marks "${raw.marks}". Must be > 0.` });
      return;
    }

    const diffRaw = String(raw.difficulty ?? 'medium').trim().toLowerCase();
    const difficulty: 'easy' | 'medium' | 'hard' =
      diffRaw === 'easy' || diffRaw === 'hard' ? diffRaw : 'medium';

    const rawCorrect = String(raw.correct_answer ?? '').trim();
    let options: QuestionOption[] = [];
    let correctAnswer: CorrectAnswerPayload = {};

    if (qType === 'mcq' || qType === 'multi_select') {
      const candidates: QuestionOption[] = [
        { id: 'a', text: String(raw.option_a ?? '').trim() },
        { id: 'b', text: String(raw.option_b ?? '').trim() },
        { id: 'c', text: String(raw.option_c ?? '').trim() },
        { id: 'd', text: String(raw.option_d ?? '').trim() },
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
        const optId = rawCorrect.toLowerCase();
        if (!options.some((o) => o.id === optId)) {
          errors.push({
            rowNumber,
            message: `MCQ correct_answer "${rawCorrect}" must match a provided option letter (a, b, c, or d).`,
          });
          return;
        }
        correctAnswer = { optionId: optId };
      } else {
        const ids = rawCorrect
          .split(/[,;|]/)
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        const validIds = ids.filter((id) => options.some((o) => o.id === id));
        if (validIds.length === 0) {
          errors.push({
            rowNumber,
            message: `multi_select correct_answer "${rawCorrect}" must list option letters like "a,c".`,
          });
          return;
        }
        correctAnswer = { optionIds: Array.from(new Set(validIds)) };
      }
    } else if (qType === 'true_false') {
      options = [
        { id: 'true', text: 'True' },
        { id: 'false', text: 'False' },
      ];
      const norm = rawCorrect.toLowerCase();
      if (norm !== 'true' && norm !== 'false') {
        errors.push({
          rowNumber,
          message: `true_false correct_answer "${rawCorrect}" must be "true" or "false".`,
        });
        return;
      }
      correctAnswer = { optionId: norm };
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
    } else {
      // short_answer / theory
      correctAnswer = { rubric: rawCorrect };
    }

    validRows.push({
      rowNumber,
      previewSubject: matchedSubject.code,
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
