import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  Download,
  Edit2,
  FileSpreadsheet,
  HelpCircle,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { isQuestionAutoGradable } from '../../lib/grading';
import {
  downloadQuestionImportTemplate,
  parseBulkQuestionText,
  parseQuestionFile,
  validateQuestionImportRows,
  type ParsedImportResult,
  type RawImportRow,
} from '../../lib/questionImport';
import { supabase } from '../../lib/supabase';
import type {
  ClassGroup,
  Exam,
  Question,
  QuestionOption,
  QuestionType,
  Subject,
} from '../../types/database';
import { Badge } from '../../components/ui/Badge';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';
import { useAuth } from '../../contexts/AuthContext';

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  mcq: 'Multiple Choice',
  true_false: 'True / False',
  fill_blank: 'Fill in the Gap',
  multi_select: 'Multiple Select',
  short_answer: 'Short Answer',
  theory: 'Long Theory',
};

const DEFAULT_OPTIONS: QuestionOption[] = [
  { id: 'a', text: '' },
  { id: 'b', text: '' },
  { id: 'c', text: '' },
  { id: 'd', text: '' },
];

export function QuestionBankPage() {
  const { user } = useAuth();
  const [questions, setQuestions] = useState<Question[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [exams, setExams] = useState<Pick<Exam, 'id' | 'title' | 'subject_id'>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Question | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Question | null>(null);

  // Bulk Import Modal state
  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<'file' | 'paste'>('file');
  const [bulkPasteText, setBulkPasteText] = useState('');
  const [rawImportRows, setRawImportRows] = useState<RawImportRow[] | null>(null);
  const [importDefaultSubjectId, setImportDefaultSubjectId] = useState('');
  const [importTargetExamId, setImportTargetExamId] = useState('');
  const [importPreview, setImportPreview] = useState<ParsedImportResult | null>(null);
  const [importFileError, setImportFileError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);

  // Form state
  const [subjectId, setSubjectId] = useState('');
  const [classId, setClassId] = useState('');
  const [questionType, setQuestionType] = useState<QuestionType>('mcq');
  const [prompt, setPrompt] = useState('');
  const [marks, setMarks] = useState('2');
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [options, setOptions] = useState<QuestionOption[]>(DEFAULT_OPTIONS);
  const [correctOptionId, setCorrectOptionId] = useState('a');
  const [correctOptionIds, setCorrectOptionIds] = useState<string[]>(['a']);
  const [acceptedAnswersText, setAcceptedAnswersText] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [shortAnswerAutoMark, setShortAnswerAutoMark] = useState(false);
  const [rubric, setRubric] = useState('');
  const [explanation, setExplanation] = useState('');
  const [allowFileUpload, setAllowFileUpload] = useState(true);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [qRes, subRes, clsRes, exRes] = await Promise.all([
        supabase
          .from('questions')
          .select('*, subjects(id, code, name), classes(id, name)')
          .order('created_at', { ascending: false }),
        supabase.from('subjects').select('*').order('name'),
        supabase.from('classes').select('*').order('name'),
        supabase.from('exams').select('id, title, subject_id').order('created_at', { ascending: false }),
      ]);
      if (qRes.error) throw qRes.error;
      if (subRes.error) throw subRes.error;
      if (clsRes.error) throw clsRes.error;
      if (exRes.error) throw exRes.error;

      setQuestions((qRes.data as Question[]) ?? []);
      const subs = (subRes.data as Subject[]) ?? [];
      setSubjects(subs);
      setClasses((clsRes.data as ClassGroup[]) ?? []);
      setExams((exRes.data as Pick<Exam, 'id' | 'title' | 'subject_id'>[]) ?? []);
      if (!subjectId && subs.length > 0) setSubjectId(subs[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load question bank.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setSubjectId(subjects[0]?.id ?? '');
    setClassId('');
    setQuestionType('mcq');
    setPrompt('');
    setMarks('2');
    setDifficulty('medium');
    setOptions(DEFAULT_OPTIONS.map((o) => ({ ...o })));
    setCorrectOptionId('a');
    setCorrectOptionIds(['a']);
    setAcceptedAnswersText('');
    setCaseSensitive(false);
    setShortAnswerAutoMark(false);
    setRubric('');
    setExplanation('');
    setAllowFileUpload(true);
    setModalOpen(true);
  };

  const openEdit = (q: Question) => {
    setEditing(q);
    setSubjectId(q.subject_id);
    setClassId(q.class_id ?? '');
    setQuestionType(q.question_type);
    setPrompt(q.prompt);
    setMarks(String(q.marks));
    setDifficulty(q.difficulty);
    setOptions(q.options?.length ? q.options : DEFAULT_OPTIONS.map((o) => ({ ...o })));
    setCorrectOptionId(q.correct_answer?.optionId ?? 'a');
    setCorrectOptionIds(q.correct_answer?.optionIds ?? []);
    const hasAccepted = Boolean(q.correct_answer?.acceptedAnswers?.length);
    setAcceptedAnswersText((q.correct_answer?.acceptedAnswers ?? []).join(', '));
    setCaseSensitive(Boolean(q.correct_answer?.caseSensitive));
    setShortAnswerAutoMark(q.question_type === 'short_answer' && hasAccepted);
    setRubric(q.correct_answer?.rubric ?? '');
    setExplanation(q.explanation ?? '');
    setAllowFileUpload(q.allow_file_upload);
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!subjectId) {
      setError('Please create/select a subject first.');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      let finalOptions: QuestionOption[] = [];
      let finalCorrect: Record<string, unknown> = {};

      if (questionType === 'mcq') {
        finalOptions = options.filter((o) => o.text.trim().length > 0);
        if (finalOptions.length < 2) throw new Error('Multiple-choice needs at least 2 options.');
        finalCorrect = { optionId: correctOptionId };
      } else if (questionType === 'true_false') {
        finalOptions = [
          { id: 'true', text: 'True' },
          { id: 'false', text: 'False' },
        ];
        finalCorrect = { optionId: correctOptionId === 'false' ? 'false' : 'true' };
      } else if (questionType === 'multi_select') {
        finalOptions = options.filter((o) => o.text.trim().length > 0);
        if (finalOptions.length < 2) throw new Error('Multiple-select needs at least 2 options.');
        if (correctOptionIds.length === 0) {
          throw new Error('Select at least one correct option for Multiple Select.');
        }
        finalCorrect = { optionIds: correctOptionIds };
      } else if (questionType === 'fill_blank' || (questionType === 'short_answer' && shortAnswerAutoMark)) {
        const answers = acceptedAnswersText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (answers.length === 0) throw new Error('Provide at least one accepted answer.');
        finalCorrect = { acceptedAnswers: answers, caseSensitive };
      } else {
        finalCorrect = { rubric };
      }

      const payload = {
        subject_id: subjectId,
        class_id: classId || null,
        question_type: questionType,
        prompt: prompt.trim(),
        options: finalOptions,
        correct_answer: finalCorrect,
        explanation: explanation.trim(),
        marks: Number(marks),
        difficulty,
        allow_file_upload: questionType === 'theory' ? allowFileUpload : false,
      };

      if (editing) {
        const { error: err } = await supabase.from('questions').update(payload).eq('id', editing.id);
        if (err) throw err;
      } else {
        const { error: err } = await supabase
          .from('questions')
          .insert({ ...payload, created_by: user?.id ?? null });
        if (err) throw err;
      }

      setModalOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save question.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      const { error: err } = await supabase.from('questions').delete().eq('id', deleteTarget.id);
      if (err) throw err;
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot delete question linked to an exam.');
    } finally {
      setSaving(false);
    }
  };

  const filtered = questions.filter((q) => {
    if (subjectFilter !== 'all' && q.subject_id !== subjectFilter) return false;
    if (typeFilter !== 'all' && q.question_type !== typeFilter) return false;
    const text = search.trim().toLowerCase();
    if (!text) return true;
    return q.prompt.toLowerCase().includes(text);
  });

  if (loading) return <LoadingSpinner label="Loading question bank..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Question Bank</h1>
          <p className="text-sm text-slate-500">
            Author objective (auto-marked) and subjective/theory (manual-graded) questions.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setImportPreview(null);
              setRawImportRows(null);
              setBulkPasteText('');
              setImportFileError(null);
              setImportSuccess(null);
              setImportDefaultSubjectId(subjects[0]?.id ?? '');
              setImportTargetExamId('');
              setImportOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-4 w-4" />
            Bulk Upload Questions
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
          >
            <Plus className="h-4 w-4" />
            Add Question
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search question prompt..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-10 pr-4 text-sm"
          />
        </div>
        <select
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm"
        >
          <option value="all">All Subjects</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} — {s.name}
            </option>
          ))}
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm"
        >
          <option value="all">All Question Types</option>
          {Object.entries(QUESTION_TYPE_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<HelpCircle className="h-6 w-6" />}
          title="No questions found"
          description="Create questions across MCQ, True/False, Fill-in-the-gap, Multiple-select, Short-answer, and Theory formats."
          action={
            <button
              type="button"
              onClick={openCreate}
              className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white"
            >
              Create First Question
            </button>
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((q) => {
            const autoMarked = isQuestionAutoGradable(q.question_type, q.correct_answer);
            return (
              <div
                key={q.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-2.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="navy">{QUESTION_TYPE_LABELS[q.question_type]}</Badge>
                      <Badge variant={autoMarked ? 'success' : 'warning'}>
                        {autoMarked ? 'Auto-Marked' : 'Manual (Theory)'}
                      </Badge>
                      <Badge variant="royal">{q.subjects?.name ?? 'Subject'}</Badge>
                      <Badge variant="neutral">{q.marks} marks</Badge>
                      <Badge
                        variant={
                          q.difficulty === 'easy'
                            ? 'success'
                            : q.difficulty === 'hard'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {q.difficulty}
                      </Badge>
                      {q.question_type === 'theory' && q.allow_file_upload && (
                        <Badge variant="royal">Script Upload Enabled</Badge>
                      )}
                    </div>
                    <p className="text-sm font-medium text-slate-900 whitespace-pre-line">{q.prompt}</p>

                    {(q.question_type === 'mcq' || q.question_type === 'multi_select') &&
                      q.options?.length > 0 && (
                        <div className="grid gap-1.5 sm:grid-cols-2 pt-1">
                          {q.options.map((opt) => {
                            const isCorrectOpt =
                              q.question_type === 'mcq'
                                ? q.correct_answer?.optionId === opt.id
                                : (q.correct_answer?.optionIds ?? []).includes(opt.id);
                            return (
                              <div
                                key={opt.id}
                                className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                                  isCorrectOpt
                                    ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-900'
                                    : 'border-slate-200 bg-slate-50 text-slate-600'
                                }`}
                              >
                                <span className="font-bold uppercase">{opt.id}.</span>
                                <span className="flex-1">{opt.text}</span>
                                {isCorrectOpt && (
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                    {q.question_type === 'true_false' && (
                      <p className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Correct Answer:{' '}
                        {q.correct_answer?.optionId === 'false' ? 'False' : 'True'}
                      </p>
                    )}

                    {(q.question_type === 'fill_blank' ||
                      (q.question_type === 'short_answer' &&
                        Boolean(q.correct_answer?.acceptedAnswers?.length))) && (
                      <p className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Accepted Answer(s): {(q.correct_answer?.acceptedAnswers ?? []).join(', ')}
                      </p>
                    )}

                    {(q.question_type === 'theory' ||
                      (q.question_type === 'short_answer' &&
                        !q.correct_answer?.acceptedAnswers?.length)) &&
                      q.correct_answer?.rubric && (
                        <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-xs text-amber-900">
                          <strong>Marking Rubric:</strong> {q.correct_answer.rubric}
                        </p>
                      )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(q)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Edit2 className="h-3.5 w-3.5 inline mr-1" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(q)}
                      className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5 inline mr-1" /> Delete
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Question Editor Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Question' : 'Create Question'}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Subject</label>
              <select
                required
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Question Type</label>
              <select
                value={questionType}
                onChange={(e) => {
                  const next = e.target.value as QuestionType;
                  setQuestionType(next);
                  if (next === 'true_false') setCorrectOptionId('true');
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                {Object.entries(QUESTION_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Marks</label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                required
                value={marks}
                onChange={(e) => setMarks(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Class (Optional)</label>
              <select
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">All Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Difficulty</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as 'easy' | 'medium' | 'hard')}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Question Prompt</label>
            <textarea
              required
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Enter the full question text..."
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>

          {/* Type-specific Answer Key Config */}
          {(questionType === 'mcq' || questionType === 'multi_select') && (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-600">
                  Answer Options ({questionType === 'mcq' ? 'Select 1 Correct' : 'Check All Correct'})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setOptions((prev) => [
                      ...prev,
                      { id: String.fromCharCode(97 + prev.length), text: '' },
                    ])
                  }
                  className="text-xs font-semibold text-royal-600 hover:underline"
                >
                  + Add Option
                </button>
              </div>
              {options.map((opt, idx) => (
                <div key={opt.id} className="flex items-center gap-2">
                  {questionType === 'mcq' ? (
                    <input
                      type="radio"
                      name="mcq-correct"
                      checked={correctOptionId === opt.id}
                      onChange={() => setCorrectOptionId(opt.id)}
                      title="Mark as correct option"
                    />
                  ) : (
                    <input
                      type="checkbox"
                      checked={correctOptionIds.includes(opt.id)}
                      onChange={(e) => {
                        setCorrectOptionIds((prev) =>
                          e.target.checked
                            ? [...prev, opt.id]
                            : prev.filter((id) => id !== opt.id),
                        );
                      }}
                    />
                  )}
                  <span className="w-6 text-xs font-bold uppercase text-slate-500">{opt.id}.</span>
                  <input
                    type="text"
                    value={opt.text}
                    onChange={(e) => {
                      const val = e.target.value;
                      setOptions((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, text: val } : item)),
                      );
                    }}
                    placeholder={`Option ${opt.id.toUpperCase()}`}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  />
                </div>
              ))}
            </div>
          )}

          {questionType === 'true_false' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <span className="block text-xs font-bold uppercase text-slate-600 mb-2">
                Correct Answer
              </span>
              <div className="flex gap-4">
                {(['true', 'false'] as const).map((v) => (
                  <label key={v} className="flex items-center gap-2 text-sm font-medium capitalize">
                    <input
                      type="radio"
                      name="tf-correct"
                      checked={correctOptionId === v}
                      onChange={() => setCorrectOptionId(v)}
                    />
                    {v}
                  </label>
                ))}
              </div>
            </div>
          )}

          {questionType === 'fill_blank' && (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <label className="block text-xs font-bold uppercase text-slate-600">
                Accepted Answers (comma-separated)
              </label>
              <input
                type="text"
                required
                value={acceptedAnswersText}
                onChange={(e) => setAcceptedAnswersText(e.target.value)}
                placeholder="e.g. photosynthesis, photo-synthesis"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={caseSensitive}
                  onChange={(e) => setCaseSensitive(e.target.checked)}
                />
                Case-sensitive matching
              </label>
            </div>
          )}

          {(questionType === 'short_answer' || questionType === 'theory') && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              {questionType === 'short_answer' && (
                <label className="flex items-center gap-2 text-sm font-semibold text-navy-900">
                  <input
                    type="checkbox"
                    checked={shortAnswerAutoMark}
                    onChange={(e) => setShortAnswerAutoMark(e.target.checked)}
                  />
                  Auto-mark automatically using accepted answers (no manual marking)
                </label>
              )}

              {questionType === 'short_answer' && shortAnswerAutoMark ? (
                <div className="space-y-2">
                  <label className="block text-xs font-bold uppercase text-slate-600">
                    Accepted Answers (comma-separated)
                  </label>
                  <input
                    type="text"
                    required
                    value={acceptedAnswersText}
                    onChange={(e) => setAcceptedAnswersText(e.target.value)}
                    placeholder="e.g. V = IR, V=IR"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={caseSensitive}
                      onChange={(e) => setCaseSensitive(e.target.checked)}
                    />
                    Case-sensitive matching
                  </label>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600">
                    Marking Rubric / Expected Points (Tutor Reference Only)
                  </label>
                  <textarea
                    rows={2}
                    value={rubric}
                    onChange={(e) => setRubric(e.target.value)}
                    placeholder="Key points or breakdown for manual grading..."
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
              )}

              {questionType === 'theory' && (
                <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={allowFileUpload}
                    onChange={(e) => setAllowFileUpload(e.target.checked)}
                  />
                  Allow students to upload PDF, Word (DOC/DOCX), or multiple image files for this theory question
                </label>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Explanation / Marking Note (Optional)
            </label>
            <input
              type="text"
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Question'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete Question"
        message="Are you sure you want to delete this question from the Question Bank?"
        confirmLabel="Delete"
        variant="danger"
        loading={saving}
      />

      {/* Bulk Question Upload Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Bulk Upload Questions & Correct Answers"
        subtitle="Import bulky objective and theory questions from Excel (.xlsx), CSV (.csv), JSON (.json), TXT, or paste directly."
        maxWidthClass="max-w-4xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/60 p-4">
            <div className="text-xs text-slate-700">
              <p className="font-bold text-navy-900">Step 1: Choose upload format or download template</p>
              <p className="mt-0.5">
                Objective questions (MCQ, True/False, Fill-Blank, Multi-Select) are auto-marked using your uploaded correct answers. Only Theory requires manual marking.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => downloadQuestionImportTemplate('xlsx')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy-800"
              >
                <Download className="h-3.5 w-3.5" /> Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => downloadQuestionImportTemplate('csv')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> CSV (.csv)
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Fallback Subject (used when <code className="font-mono">subject_code</code> is blank)
              </label>
              <select
                value={importDefaultSubjectId}
                onChange={(e) => {
                  const nextSubjId = e.target.value;
                  setImportDefaultSubjectId(nextSubjId);
                  if (rawImportRows) {
                    setImportPreview(
                      validateQuestionImportRows(
                        rawImportRows,
                        subjects,
                        classes,
                        nextSubjId || undefined,
                      ),
                    );
                  }
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">None (Require subject_code in every row)</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Also Add Directly to an Examination (Optional)
              </label>
              <select
                value={importTargetExamId}
                onChange={(e) => setImportTargetExamId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Question Bank Only (Assign to exam later)</option>
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Mode switcher: Spreadsheet/File vs Paste Text */}
          <div className="flex gap-2 border-b border-slate-200 pb-2">
            <button
              type="button"
              onClick={() => setImportMode('file')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                importMode === 'file'
                  ? 'bg-navy-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Spreadsheet / File (.xlsx, .csv, .json, .txt)
            </button>
            <button
              type="button"
              onClick={() => setImportMode('paste')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                importMode === 'paste'
                  ? 'bg-navy-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              Paste Bulky Questions (Text)
            </button>
          </div>

          {importMode === 'file' ? (
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-6 text-center hover:border-royal-600 hover:bg-blue-50/30">
              <Upload className="h-6 w-6 text-royal-600" />
              <span className="mt-2 text-sm font-semibold text-slate-800">
                Step 2: Choose .xlsx, .csv, .json, or .txt file to preview
              </span>
              <span className="mt-0.5 text-xs text-slate-500">
                Flexible headers supported (Question, A/B/C/D, Answer, Marks, Type). Validated before saving.
              </span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv,.json,.txt"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setImportFileError(null);
                  setImportSuccess(null);
                  try {
                    const rawRows = await parseQuestionFile(file);
                    setRawImportRows(rawRows);
                    const validated = validateQuestionImportRows(
                      rawRows,
                      subjects,
                      classes,
                      importDefaultSubjectId || undefined,
                    );
                    setImportPreview(validated);
                  } catch (err) {
                    setRawImportRows(null);
                    setImportFileError(
                      err instanceof Error ? err.message : 'Unable to parse uploaded file.',
                    );
                    setImportPreview(null);
                  }
                }}
              />
            </label>
          ) : (
            <div className="space-y-2.5">
              <textarea
                rows={7}
                value={bulkPasteText}
                onChange={(e) => setBulkPasteText(e.target.value)}
                placeholder={`Paste multiple questions separated by blank lines, e.g.:\n\n1. Which organelle produces ATP in eukaryotic cells?\nA. Nucleus\nB. Mitochondria\nC. Ribosome\nD. Lysosome\nAnswer: B\nMarks: 2\n\n2. Explain glycolysis and state its net ATP yield.\nType: theory\nMarks: 10`}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:bg-white"
              />
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-500">
                  Tip: Use <code className="font-mono">Answer: B</code> (or put <code className="font-mono">*</code> next to the right option). Add <code className="font-mono">Type: theory</code> for manual theory questions.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setImportFileError(null);
                    setImportSuccess(null);
                    const rawRows = parseBulkQuestionText(bulkPasteText);
                    if (rawRows.length === 0) {
                      setRawImportRows(null);
                      setImportPreview(null);
                      setImportFileError('No questions detected in pasted text.');
                      return;
                    }
                    setRawImportRows(rawRows);
                    const validated = validateQuestionImportRows(
                      rawRows,
                      subjects,
                      classes,
                      importDefaultSubjectId || undefined,
                    );
                    setImportPreview(validated);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-royal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-royal-700"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Parse &amp; Preview Questions
                </button>
              </div>
            </div>
          )}

          {importFileError && <ErrorBanner message={importFileError} />}

          {importSuccess && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
              {importSuccess}
            </div>
          )}

          {importPreview && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                <Badge variant="success">{importPreview.validRows.length} Valid Ready</Badge>
                <Badge variant="royal">
                  {importPreview.validRows.filter((r) => r.isAutoMarked).length} Auto-Marked
                </Badge>
                <Badge variant="warning">
                  {importPreview.validRows.filter((r) => !r.isAutoMarked).length} Theory (Manual)
                </Badge>
                {importPreview.errors.length > 0 && (
                  <Badge variant="danger">{importPreview.errors.length} Row Errors</Badge>
                )}
              </div>

              {importPreview.errors.length > 0 && (
                <div className="max-h-32 overflow-y-auto rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-1">
                  {importPreview.errors.map((err, i) => (
                    <p key={i}>
                      <strong>Row {err.rowNumber}:</strong> {err.message}
                    </p>
                  ))}
                </div>
              )}

              {importPreview.validRows.length > 0 && (
                <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2">Row</th>
                        <th className="px-3 py-2">Subject</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Grading</th>
                        <th className="px-3 py-2">Correct Answer</th>
                        <th className="px-3 py-2">Marks</th>
                        <th className="px-3 py-2">Prompt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {importPreview.validRows.map((r) => (
                        <tr key={r.rowNumber}>
                          <td className="px-3 py-2 font-mono">{r.rowNumber}</td>
                          <td className="px-3 py-2 font-semibold">{r.previewSubject}</td>
                          <td className="px-3 py-2">{r.payload.question_type}</td>
                          <td className="px-3 py-2">
                            <Badge variant={r.isAutoMarked ? 'success' : 'warning'}>
                              {r.isAutoMarked ? 'Auto' : 'Manual'}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 max-w-[160px] truncate font-medium text-emerald-700">
                            {r.previewAnswer}
                          </td>
                          <td className="px-3 py-2">{r.payload.marks}</td>
                          <td className="px-3 py-2 truncate max-w-xs">{r.payload.prompt}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Close
            </button>
            <button
              type="button"
              disabled={importing || !importPreview || importPreview.validRows.length === 0}
              onClick={async () => {
                if (!importPreview || importPreview.validRows.length === 0) return;
                setImporting(true);
                setImportFileError(null);
                try {
                  const rowsToInsert = importPreview.validRows.map((r) => ({
                    ...r.payload,
                    created_by: user?.id ?? null,
                  }));

                  // Chunked insert so bulky uploads (hundreds of questions) succeed reliably
                  const insertedIds: string[] = [];
                  const chunkSize = 100;
                  for (let i = 0; i < rowsToInsert.length; i += chunkSize) {
                    const chunk = rowsToInsert.slice(i, i + chunkSize);
                    const { data: inserted, error: insErr } = await supabase
                      .from('questions')
                      .insert(chunk)
                      .select('id');
                    if (insErr) throw insErr;
                    for (const row of inserted ?? []) {
                      insertedIds.push(row.id);
                    }
                  }

                  let linkedMessage = '';
                  if (importTargetExamId && insertedIds.length > 0) {
                    const { data: existingLinks } = await supabase
                      .from('exam_questions')
                      .select('order_index')
                      .eq('exam_id', importTargetExamId)
                      .order('order_index', { ascending: false })
                      .limit(1);

                    const startIdx =
                      existingLinks && existingLinks.length > 0
                        ? Number(existingLinks[0].order_index) + 1
                        : 0;

                    for (let i = 0; i < insertedIds.length; i += chunkSize) {
                      const slice = insertedIds.slice(i, i + chunkSize);
                      const { error: linkErr } = await supabase.from('exam_questions').insert(
                        slice.map((qid, offset) => ({
                          exam_id: importTargetExamId,
                          question_id: qid,
                          order_index: startIdx + i + offset,
                        })),
                      );
                      if (linkErr) throw linkErr;
                    }
                    const examName = exams.find((ex) => ex.id === importTargetExamId)?.title ?? 'selected exam';
                    linkedMessage = ` and linked them to "${examName}"`;
                  }

                  setImportSuccess(
                    `Successfully imported ${rowsToInsert.length} questions into the Question Bank${linkedMessage}!`,
                  );
                  setImportPreview(null);
                  setRawImportRows(null);
                  setBulkPasteText('');
                  await loadData();
                } catch (err) {
                  setImportFileError(
                    err instanceof Error ? err.message : 'Bulk import failed.',
                  );
                } finally {
                  setImporting(false);
                }
              }}
              className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-40"
            >
              {importing
                ? 'Importing...'
                : `Import ${importPreview?.validRows.length ?? 0} Questions`}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
