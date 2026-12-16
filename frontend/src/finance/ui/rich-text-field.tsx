import { t as uiText, formatMessage } from "../i18n";
import { useEffect, useId } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import CharacterCount from "@tiptap/extension-character-count";
import Image from "@tiptap/extension-image";
import { Button, Text } from "./primitives";
import { Select } from "./select";

export function RichTextField({
  label,
  labelAction,
  value,
  onChange,
  maxLength = 28000,
  imageControl,
}: {
  label: string;
  labelAction?: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  imageControl?: (insert: (url: string) => void) => React.ReactNode;
}) {
  const id = useId();
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        code: false,
        link: false,
        heading: { levels: [2, 3] },
      }),
      CharacterCount.configure({ limit: maxLength }),
      Image.configure({ allowBase64: false }),
    ],
    content: value,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-labelledby": `${id}-label`,
        "aria-describedby": `${id}-count`,
        class: "ui-rich-text-content",
      },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? "" : editor.getHTML()),
  });
  useEffect(() => {
    if (editor && value !== editor.getHTML() && !(editor.isEmpty && !value))
      editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value]);
  return (
    <div className="ui-field">
      {labelAction ? <div className="ui-field-label-row"><span id={`${id}-label`}>{label}</span>{labelAction}</div>
        : <span id={`${id}-label`}>{label}</span>}
      <div className="ui-rich-text">
        <div
          className="ui-rich-text-toolbar"
          role="group"
          aria-label={formatMessage("Форматирование: {0}", label)}
        >
          <Button
            size="sm"
            variant="text"
            aria-label={uiText("Полужирный")}
            aria-pressed={editor?.isActive("bold") || false}
            onClick={() => editor?.chain().focus().toggleBold().run()}
          >
            <strong aria-hidden="true" translate="no">B</strong>
          </Button>
          <Button
            size="sm"
            variant="text"
            aria-label={uiText("Курсив")}
            aria-pressed={editor?.isActive("italic") || false}
            onClick={() => editor?.chain().focus().toggleItalic().run()}
          >
            <em aria-hidden="true" translate="no">I</em>
          </Button>
          <Select
            label={formatMessage("Стиль текста: {0}", label)}
            value={
              editor?.isActive("heading", { level: 2 })
                ? "h2"
                : editor?.isActive("heading", { level: 3 })
                  ? "h3"
                  : "p"
            }
            options={[
              { value: "p", label: "Обычный текст" },
              { value: "h2", label: "Заголовок" },
              { value: "h3", label: "Подзаголовок" },
            ]}
            onChange={(v) =>
              v === "p"
                ? editor?.chain().focus().setParagraph().run()
                : editor
                    ?.chain()
                    .focus()
                    .setHeading({ level: v === "h2" ? 2 : 3 })
                    .run()
            }
          />
          <Button
            size="sm"
            variant="text"
            aria-pressed={editor?.isActive("bulletList") || false}
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
          >
            {uiText("Список")}
          </Button>
          <Button
            size="sm"
            variant="text"
            aria-pressed={editor?.isActive("orderedList") || false}
            onClick={() => editor?.chain().focus().toggleOrderedList().run()}
          >
            {uiText("Нумерация")}
          </Button>
        </div>
        <EditorContent editor={editor} />
      </div>
      <Text size="caption" tone="muted" id={`${id}-count`}>
        {editor?.storage.characterCount.characters() || 0} / {maxLength}
      </Text>
      {imageControl?.((src) => {
        editor?.chain().focus().setImage({ src }).run();
      })}
    </div>
  );
}
