import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import clsx from "clsx";

interface PasswordInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  autoComplete?: string;
}

export const PasswordInput: React.FC<PasswordInputProps> = ({
  id,
  value,
  onChange,
  placeholder,
  disabled,
  className,
  autoComplete = "new-password",
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <div className={clsx("relative flex items-center", className)}>
      <input
        id={id}
        type={visible ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete={autoComplete}
        className="w-full h-9 pl-3 pr-10 rounded-md bg-surface border border-border-strong text-sm text-ink-primary placeholder:text-ink-muted focus:border-accent focus:outline-none disabled:opacity-50"
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        disabled={disabled}
        aria-label={visible ? "Sembunyikan password" : "Tampilkan password"}
        className="absolute right-1.5 p-1.5 rounded text-ink-muted hover:text-ink-primary hover:bg-subtle transition-colors"
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
};
