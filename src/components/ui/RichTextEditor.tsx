import { useEffect, useRef } from 'react';
import DOMPurify from 'dompurify';
import {
  Bold,
  Italic,
  List,
  ListOrdered,
  Quote,
  RemoveFormatting,
  Underline,
} from 'lucide-react';

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  disabled?: boolean;
  disableCopyPaste?: boolean;
}

export function sanitizeRichHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'br', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'blockquote', 'div'],
    ALLOWED_ATTR: [],
  });
}

export function RichTextEditor({
  value,
  onChange,
  placeholder = 'Type your detailed theory answer here...',
  disabled = false,
  disableCopyPaste = false,
}: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastExternalValue = useRef<string>(value);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (value !== lastExternalValue.current && el.innerHTML !== value) {
      el.innerHTML = sanitizeRichHtml(value || '');
      lastExternalValue.current = value;
    }
  }, [value]);

  useEffect(() => {
    const el = editorRef.current;
    if (el && value && el.innerHTML === '') {
      el.innerHTML = sanitizeRichHtml(value);
    }
  }, []);

  const exec = (cmd: string) => {
    if (disabled) return;
    editorRef.current?.focus();
    document.execCommand(cmd, false);
    const cleaned = sanitizeRichHtml(editorRef.current?.innerHTML ?? '');
    lastExternalValue.current = cleaned;
    onChange(cleaned);
  };

  const handleInput = () => {
    const raw = editorRef.current?.innerHTML ?? '';
    const cleaned = sanitizeRichHtml(raw);
    lastExternalValue.current = cleaned;
    onChange(cleaned);
  };

  return (
    <div className="overflow-hidden rounded-xl border border-slate-300 bg-white focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20">
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50 px-3 py-2">
        <button
          type="button"
          onClick={() => exec('bold')}
          disabled={disabled}
          title="Bold"
          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
        >
          <Bold className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => exec('italic')}
          disabled={disabled}
          title="Italic"
          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
        >
          <Italic className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => exec('underline')}
          disabled={disabled}
          title="Underline"
          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
        >
          <Underline className="h-4 w-4" />
        </button>
        <span className="mx-1 h-4 w-px bg-slate-300" />
        <button
          type="button"
          onClick={() => exec('insertUnorderedList')}
          disabled={disabled}
          title="Bullet List"
          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
        >
          <List className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => exec('insertOrderedList')}
          disabled={disabled}
          title="Numbered List"
          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
        >
          <ListOrdered className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => exec('formatBlock')}
          disabled={disabled}
          title="Clear Formatting"
          onMouseDown={(e) => {
            e.preventDefault();
            exec('removeFormat');
          }}
          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
        >
          <RemoveFormatting className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (!disabled) {
              editorRef.current?.focus();
              document.execCommand('formatBlock', false, 'blockquote');
              handleInput();
            }
          }}
          disabled={disabled}
          title="Quote"
          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
        >
          <Quote className="h-4 w-4" />
        </button>
      </div>
      <div
        ref={editorRef}
        contentEditable={!disabled}
        suppressContentEditableWarning
        onInput={handleInput}
        onPaste={(e) => {
          if (disableCopyPaste) {
            e.preventDefault();
          }
        }}
        onCopy={(e) => {
          if (disableCopyPaste) {
            e.preventDefault();
          }
        }}
        data-placeholder={placeholder}
        className="prose-theory min-h-[200px] max-h-[380px] overflow-y-auto px-4 py-3 text-sm text-slate-800 outline-none empty:before:pointer-events-none empty:before:text-slate-400 empty:before:content-[attr(data-placeholder)]"
      />
    </div>
  );
}
