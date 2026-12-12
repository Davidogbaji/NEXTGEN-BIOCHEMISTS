import { describe, expect, it } from 'vitest';
import { parseBulkQuestionText, validateQuestionImportRows } from '../lib/questionImport';
import type { ClassGroup, Subject } from '../types/database';

const SUBJECTS: Subject[] = [
  {
    id: 'sub-1',
    code: 'MTH-101',
    name: 'Mathematics',
    description: '',
    created_by: null,
    created_at: '',
    updated_at: '',
  },
  {
    id: 'sub-2',
    code: 'PHY-101',
    name: 'Physics',
    description: '',
    created_by: null,
    created_at: '',
    updated_at: '',
  },
];

const CLASSES: ClassGroup[] = [
  {
    id: 'cls-1',
    name: 'SS3 Science A',
    academic_year: '2026/2027',
    description: '',
    created_by: null,
    created_at: '',
    updated_at: '',
  },
];

describe('Bulk Question Import Validator', () => {
  it('validates and transforms all 6 question types cleanly', () => {
    const result = validateQuestionImportRows(
      [
        {
          subject_code: 'MTH-101',
          class_name: 'SS3 Science A',
          question_type: 'mcq',
          prompt: '2 + 2 = ?',
          option_a: '3',
          option_b: '4',
          correct_answer: 'b',
          marks: 2,
        },
        {
          subject_code: 'PHY-101',
          question_type: 'true_false',
          prompt: 'Light travels faster than sound.',
          correct_answer: 'true',
          marks: 1,
        },
        {
          subject_code: 'PHY-101',
          question_type: 'fill_blank',
          prompt: 'Unit of power is ______.',
          correct_answer: 'Watt,W',
          marks: 2,
        },
        {
          subject_code: 'MTH-101',
          question_type: 'multi_select',
          prompt: 'Select prime numbers',
          option_a: '2',
          option_b: '4',
          option_c: '5',
          correct_answer: 'a,c',
          marks: 3,
        },
        {
          subject_code: 'PHY-101',
          question_type: 'short_answer',
          prompt: 'State Hooke Law',
          correct_answer: 'F = kx within elastic limit',
          marks: 3,
        },
        {
          subject_code: 'MTH-101',
          question_type: 'theory',
          prompt: 'Prove Pythagoras theorem',
          correct_answer: '10 marks rubric',
          marks: 10,
          allow_file_upload: true,
        },
      ],
      SUBJECTS,
      CLASSES,
    );

    expect(result.errors).toHaveLength(0);
    expect(result.validRows).toHaveLength(6);
    expect(result.validRows[0].payload.class_id).toBe('cls-1');
    expect(result.validRows[0].payload.correct_answer).toEqual({ optionId: 'b' });
    expect(result.validRows[3].payload.correct_answer).toEqual({ optionIds: ['a', 'c'] });
    expect(result.validRows[5].payload.allow_file_upload).toBe(true);
  });

  it('reports row-level errors for missing prompt, invalid type, or bad option reference', () => {
    const result = validateQuestionImportRows(
      [
        { subject_code: 'MTH-101', question_type: 'mcq', prompt: '' },
        { subject_code: 'MTH-101', question_type: 'unknown_type', prompt: 'Hello' },
        {
          subject_code: 'MTH-101',
          question_type: 'mcq',
          prompt: 'Pick one',
          option_a: 'Yes',
          option_b: 'No',
          correct_answer: 'd',
        },
      ],
      SUBJECTS,
      CLASSES,
    );

    expect(result.validRows).toHaveLength(0);
    expect(result.errors).toHaveLength(3);
    expect(result.errors[0].rowNumber).toBe(2);
    expect(result.errors[1].rowNumber).toBe(3);
    expect(result.errors[2].rowNumber).toBe(4);
  });

  it('accepts flexible header aliases, option text answers, and bulk pasted text', () => {
    const pasted = `
1. Which organelle produces ATP?
A. Nucleus
B. Mitochondria
C. Ribosome
D. Golgi
Answer: B
Marks: 2

2. Explain glycolysis in detail.
Type: theory
Marks: 10
Answer: Mention glucose phosphorylation and pyruvate
`;
    const parsedRows = parseBulkQuestionText(pasted);
    expect(parsedRows).toHaveLength(2);

    const validated = validateQuestionImportRows(
      [
        ...parsedRows,
        {
          // Simulate spreadsheet with human-friendly headers & full option text answer
          Question: 'What is 3 * 3?',
          Type: 'objective',
          A: '6',
          B: '9',
          C: '12',
          Answer: '9',
          Marks: 2,
        } as Record<string, unknown>,
      ],
      SUBJECTS,
      CLASSES,
      'sub-1',
    );

    expect(validated.errors).toHaveLength(0);
    expect(validated.validRows).toHaveLength(3);
    expect(validated.validRows[0].isAutoMarked).toBe(true);
    expect(validated.validRows[0].payload.correct_answer).toEqual({ optionId: 'b' });
    expect(validated.validRows[1].isAutoMarked).toBe(false);
    expect(validated.validRows[1].payload.question_type).toBe('theory');
    expect(validated.validRows[2].payload.question_type).toBe('mcq');
    expect(validated.validRows[2].payload.correct_answer).toEqual({ optionId: 'b' });
  });
});
