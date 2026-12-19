import React, { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import { SearchIcon } from './Icons';

export interface DebouncedSearchInputHandle {
  setValue: (next: string) => void;
}

interface DebouncedSearchInputProps {
  onDebouncedChange: (value: string) => void;
  placeholder: string;
  ariaLabel?: string;
  delayMs?: number;
  compact?: boolean;
}

export const DebouncedSearchInput = forwardRef<
  DebouncedSearchInputHandle,
  DebouncedSearchInputProps
>(({ onDebouncedChange, placeholder, ariaLabel, delayMs = 150, compact = false }, ref) => {
  const [value, setValue] = useState('');

  useImperativeHandle(
    ref,
    () => ({
      setValue(next: string) {
        setValue(next);
        onDebouncedChange(next);
      },
    }),
    [onDebouncedChange]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      onDebouncedChange(value);
    }, delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs, onDebouncedChange]);

  return (
    <label className="flex-1 block">
      <span className="sr-only">{ariaLabel ?? placeholder}</span>
      <div className="relative flex items-center">
        <SearchIcon className="w-[18px] h-[18px] text-light-on-surface-variant absolute start-3 pointer-events-none" />
        <input
          type="search"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          className={`w-full ps-10 pe-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface placeholder:text-light-on-surface-variant font-body text-[14px] focus:border-light-primary focus:outline-none ${
            compact ? 'min-h-[44px]' : 'min-h-[44px]'
          }`}
        />
      </div>
    </label>
  );
});

DebouncedSearchInput.displayName = 'DebouncedSearchInput';
