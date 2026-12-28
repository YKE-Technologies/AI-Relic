import type { InputHTMLAttributes, SelectHTMLAttributes } from "react";
import { Search } from "lucide-react";

const BASE_INPUT_CLS =
  "w-full rounded-md bg-surface-inset border border-hairline px-2.5 py-1.5 text-body text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-focus-ring transition-colors duration-[var(--motion-fast)] disabled:opacity-45 disabled:cursor-not-allowed";

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {}

export function TextInput({ className = "", ...rest }: TextInputProps) {
  return <input className={`${BASE_INPUT_CLS} ${className}`.trim()} {...rest} />;
}

export interface SelectInputProps extends SelectHTMLAttributes<HTMLSelectElement> {}

export function SelectInput({ className = "", children, ...rest }: SelectInputProps) {
  return (
    <select className={`${BASE_INPUT_CLS} cursor-pointer ${className}`.trim()} {...rest}>
      {children}
    </select>
  );
}

export interface SearchInputProps extends InputHTMLAttributes<HTMLInputElement> {}

export function SearchInput({ className = "", ...rest }: SearchInputProps) {
  return (
    <div className="relative flex items-center">
      <Search
        aria-hidden="true"
        className="w-3.5 h-3.5 text-ink-tertiary pointer-events-none absolute left-2.5"
      />
      <input
        type="search"
        className={`${BASE_INPUT_CLS} pl-8 ${className}`.trim()}
        {...rest}
      />
    </div>
  );
}
