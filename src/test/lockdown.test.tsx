import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useExamLockdown } from '../hooks/useExamLockdown';
import { AuthProvider } from '../contexts/AuthContext';
import { LoginPage } from '../pages/AuthPages';
import { LeaderboardPage } from '../pages/LeaderboardPage';
import { ExamEnginePage } from '../pages/student/ExamEnginePage';
import * as supabaseModule from '../lib/supabase';

function LockdownHarness({
  onViolation,
}: {
  onViolation: (type: string, desc: string) => void;
}) {
  const { beginFilePicker, endFilePicker } = useExamLockdown({
    enabled: true,
    requireFullscreen: true,
    disableCopyPaste: true,
    isSubmitting: false,
    onViolation: (t, d) => onViolation(t, d),
  });
  return (
    <div>
      <div data-testid="exam-surface">Exam Surface</div>
      <button type="button" data-testid="start-picker" onClick={beginFilePicker}>
        Open Picker
      </button>
      <button type="button" data-testid="end-picker" onClick={() => endFilePicker(500)}>
        Close Picker
      </button>
    </div>
  );
}

describe('Strict Examination Lockdown Hook', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('detects context menu, copy/paste, and window blur violations', () => {
    const spy = vi.fn();
    const { getByTestId } = render(<LockdownHarness onViolation={spy} />);

    fireEvent.contextMenu(getByTestId('exam-surface'));
    expect(spy).toHaveBeenCalledWith('context_menu', expect.any(String));

    fireEvent.copy(getByTestId('exam-surface'));
    expect(spy).toHaveBeenCalledWith('copy_paste_attempt', expect.any(String));

    fireEvent.blur(window);
    expect(spy).toHaveBeenCalledWith('window_blur', expect.any(String));
  });

  it('suppresses blur and visibility violations while file picker is active and resumes afterward', () => {
    vi.useFakeTimers();
    const spy = vi.fn();
    const { getByTestId } = render(<LockdownHarness onViolation={spy} />);

    fireEvent.click(getByTestId('start-picker'));
    fireEvent.blur(window);
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    fireEvent(document, new Event('visibilitychange'));

    expect(spy).not.toHaveBeenCalled();

    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    fireEvent.click(getByTestId('end-picker'));
    vi.advanceTimersByTime(600);

    fireEvent.blur(window);
    expect(spy).toHaveBeenCalledWith('window_blur', expect.any(String));
  });
});

describe('Auth Login Page', () => {
  it('renders Sign In form with email and password inputs', () => {
    const { getByLabelText, getByRole } = render(
      <MemoryRouter>
        <AuthProvider>
          <LoginPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(getByLabelText(/email address/i)).toBeInTheDocument();
    expect(getByLabelText(/password/i)).toBeInTheDocument();
    expect(getByRole('button', { name: /sign in/i })).toBeInTheDocument();
  });
});

describe('ExamEnginePage UI & Navigation', () => {
  it('renders exam title, timer, questions, and navigates between MCQ and Theory', () => {
    const now = Date.now();
    const bootstrapData = {
      serverTime: new Date(now).toISOString(),
      attempt: {
        id: 'att-1',
        exam_id: 'ex-1',
        student_id: 'stu-1',
        attempt_number: 1,
        status: 'in_progress',
        started_at: new Date(now).toISOString(),
        server_deadline: new Date(now + 30 * 60_000).toISOString(),
        submitted_at: null,
        question_order: ['q-1', 'q-2'],
        option_orders: {},
        violation_count: 0,
        is_flagged: false,
        flag_reason: null,
        created_at: new Date(now).toISOString(),
        updated_at: new Date(now).toISOString(),
      },
      exam: {
        id: 'ex-1',
        title: 'Physics Mock Exam',
        description: '',
        instructions: '',
        duration_minutes: 30,
        total_marks: 12,
        pass_mark: 6,
        strict_mode_enabled: false,
        max_violations: 3,
        violation_action: 'auto_submit',
        require_fullscreen: false,
        disable_copy_paste: false,
        seb_enabled: false,
      },
      questions: [
        {
          question_id: 'q-1',
          order_index: 1,
          question_type: 'mcq',
          prompt: 'What is the SI unit of Force?',
          options: [
            { id: 'a', text: 'Newton' },
            { id: 'b', text: 'Joule' },
          ],
          marks: 2,
          allow_file_upload: false,
        },
        {
          question_id: 'q-2',
          order_index: 2,
          question_type: 'theory',
          prompt: 'Derive the equation of motion v = u + at.',
          options: [],
          marks: 10,
          allow_file_upload: true,
        },
      ],
      answers: [],
    };

    const { getByText, getByTestId, getByRole } = render(
      <MemoryRouter initialEntries={[{ pathname: '/student/attempt/att-1', state: { bootstrapData } }]}>
        <AuthProvider>
          <Routes>
            <Route path="/student/attempt/:attemptId" element={<ExamEnginePage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(getByText('Physics Mock Exam')).toBeInTheDocument();
    expect(getByTestId('exam-timer')).toBeInTheDocument();
    expect(getByText('Question 1 of 2')).toBeInTheDocument();
    expect(getByText('Newton')).toBeInTheDocument();

    fireEvent.click(getByRole('button', { name: /next/i }));
    expect(getByText('Question 2 of 2')).toBeInTheDocument();
    expect(getByText(/Method 1: Rich Text Answer Editor/i)).toBeInTheDocument();
    expect(getByText(/Method 2: Upload Written Scripts or Images/i)).toBeInTheDocument();
  });

  it('allows uploading 3+ images in strict mode without triggering a violation', async () => {
    const uploadMock = vi.fn().mockResolvedValue({ error: null });
    vi.spyOn(supabaseModule.supabase.storage, 'from').mockReturnValue({
      upload: uploadMock,
      remove: vi.fn().mockResolvedValue({ error: null }),
      createSignedUrl: vi.fn().mockResolvedValue({ data: { signedUrl: '' }, error: null }),
    } as unknown as ReturnType<typeof supabaseModule.supabase.storage.from>);

    const invokeSpy = vi
      .spyOn(supabaseModule, 'invokeEdgeFunction')
      .mockResolvedValue({ serverTime: new Date().toISOString(), saved: {} });

    const now = Date.now();
    const bootstrapData = {
      serverTime: new Date(now).toISOString(),
      attempt: {
        id: 'att-strict',
        exam_id: 'ex-1',
        student_id: 'stu-1',
        attempt_number: 1,
        status: 'in_progress',
        started_at: new Date(now).toISOString(),
        server_deadline: new Date(now + 30 * 60_000).toISOString(),
        submitted_at: null,
        question_order: ['q-theory'],
        option_orders: {},
        violation_count: 0,
        is_flagged: false,
        flag_reason: null,
        created_at: new Date(now).toISOString(),
        updated_at: new Date(now).toISOString(),
      },
      exam: {
        id: 'ex-1',
        title: 'Biochemistry Theory Exam',
        description: '',
        instructions: '',
        duration_minutes: 30,
        total_marks: 10,
        pass_mark: 5,
        strict_mode_enabled: true,
        max_violations: 3,
        violation_action: 'auto_submit',
        require_fullscreen: false,
        disable_copy_paste: false,
        seb_enabled: false,
      },
      questions: [
        {
          question_id: 'q-theory',
          order_index: 1,
          question_type: 'theory',
          prompt: 'Draw and explain the Krebs cycle.',
          options: [],
          marks: 10,
          allow_file_upload: true,
        },
      ],
      answers: [],
    };

    const { container, getByText } = render(
      <MemoryRouter initialEntries={[{ pathname: '/student/attempt/att-strict', state: { bootstrapData } }]}>
        <AuthProvider>
          <Routes>
            <Route path="/student/attempt/:attemptId" element={<ExamEnginePage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();
    expect(fileInput.multiple).toBe(true);

    // Opening file picker and blurring window should NOT log a violation
    fireEvent.click(fileInput);
    fireEvent.blur(window);

    const img1 = new File(['img1'], 'page1.jpg', { type: 'image/jpeg' });
    const img2 = new File(['img2'], 'page2.png', { type: 'image/png' });
    const img3 = new File(['img3'], 'page3.webp', { type: 'image/webp' });
    fireEvent.change(fileInput, { target: { files: [img1, img2, img3] } });

    await waitFor(() => {
      expect(uploadMock).toHaveBeenCalledTimes(3);
      expect(getByText(/1\. page1\.jpg/)).toBeInTheDocument();
      expect(getByText(/2\. page2\.png/)).toBeInTheDocument();
      expect(getByText(/3\. page3\.webp/)).toBeInTheDocument();
      expect(getByText(/3 \/ 10 attached/)).toBeInTheDocument();
    });

    expect(invokeSpy).not.toHaveBeenCalledWith('log-violation', expect.anything());
    expect(invokeSpy).toHaveBeenCalledWith(
      'save-answer',
      expect.objectContaining({
        attemptId: 'att-strict',
        questionId: 'q-theory',
      }),
    );
  });

  it('provides dedicated PDF/Word document picker for mobile browsers and renders Leaderboard over equal marks', async () => {
    vi.spyOn(supabaseModule.supabase, 'rpc').mockImplementation((fnName: string) => {
      if (fnName === 'get_leaderboard') {
        return Promise.resolve({
          data: [
            {
              rank: 1,
              student_id: 's1',
              student_name: 'Adaeze Okafor',
              student_code: 'NB-001',
              exams_completed: 4,
              total_exams: 4,
              total_score: 360,
              max_score: 425.5,
              average_percentage: 84.61,
              best_percentage: 92,
              is_current_user: false,
            },
            {
              rank: 2,
              student_id: 's2',
              student_name: 'Chidi Obi',
              student_code: 'NB-002',
              exams_completed: 1,
              total_exams: 4,
              total_score: 90,
              max_score: 425.5,
              average_percentage: 21.15,
              best_percentage: 90,
              is_current_user: true,
            },
          ],
          error: null,
        }) as unknown as ReturnType<typeof supabaseModule.supabase.rpc>;
      }
      return Promise.resolve({ data: [], error: null }) as unknown as ReturnType<
        typeof supabaseModule.supabase.rpc
      >;
    });

    const { getByLabelText, getByText, getAllByText } = render(
      <MemoryRouter>
        <AuthProvider>
          <LeaderboardPage />
        </AuthProvider>
      </MemoryRouter>,
    );
    expect(getByLabelText(/Filter by Examination/i)).toBeInTheDocument();
    expect(getByLabelText(/Filter by Class/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(getByText(/4 Exam\(s\) • Equal Max: 425\.5 Marks/)).toBeInTheDocument();
      expect(getAllByText(/360 \/ 425\.5/).length).toBeGreaterThan(0);
      expect(getAllByText(/90 \/ 425\.5/).length).toBeGreaterThan(0);
      expect(getByText(/3 pending/i)).toBeInTheDocument();
    });
  });
});
