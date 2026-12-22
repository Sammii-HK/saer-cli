import type { ButtonHTMLAttributes } from "react";

export function Button({ className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={`min-h-11 rounded-md bg-brand px-4 py-2 font-medium text-white hover:bg-brand-strong focus-visible:ring-2 focus-visible:ring-brand ${className}`}
      {...rest}
    />
  );
}
