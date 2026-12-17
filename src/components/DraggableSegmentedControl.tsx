import React from 'react';
import { useDraggablePill } from '../hooks/useDraggablePill';

export interface SegmentedOption<T extends string> {
  id: T;
  label: React.ReactNode;
}

interface DraggableSegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  soundEnabled?: boolean;
  equalWidth?: boolean;
  surfaceClassName?: string;
  pillClassName?: string;
  buttonClassName?: string;
  activeTextClassName?: string;
  inactiveTextClassName?: string;
  deps?: ReadonlyArray<unknown>;
}

export function DraggableSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  soundEnabled = false,
  equalWidth = false,
  surfaceClassName = 'folio-glass',
  pillClassName = 'bg-white dark:bg-white/15 shadow-xs',
  buttonClassName = 'px-3.5 py-2 text-xs',
  activeTextClassName = 'text-black dark:text-white font-semibold',
  inactiveTextClassName = 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white',
  deps = [],
}: DraggableSegmentedControlProps<T>) {
  const keys = options.map((o) => o.id);
  const {
    trackRef,
    setItemRef,
    visualKey,
    pillIndicatorStyle,
    trackHandlers,
    trackStyle,
  } = useDraggablePill({
    keys,
    activeKey: value,
    onSelect: onChange,
    soundEnabled,
    deps: [options.length, ...deps],
  });

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      style={trackStyle}
      {...trackHandlers}
      className={`${surfaceClassName} relative p-1 rounded-full flex items-center gap-0.5 overflow-x-auto no-scrollbar`}
    >
      <div
        aria-hidden="true"
        className={`absolute top-1 bottom-1 rounded-full pointer-events-none ${pillClassName}`}
        style={pillIndicatorStyle}
      />

      {options.map((opt) => {
        const isVisualActive = visualKey === opt.id;
        return (
          <button
            key={opt.id}
            ref={setItemRef(opt.id)}
            type="button"
            role="tab"
            aria-selected={value === opt.id}
            onClick={() => {
              if (opt.id !== value) {
                onChange(opt.id);
              }
            }}
            className={`relative z-10 whitespace-nowrap rounded-full flex items-center justify-center gap-1.5 font-medium transition-colors duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${
              equalWidth ? 'flex-1' : 'shrink-0'
            } ${buttonClassName} ${isVisualActive ? activeTextClassName : inactiveTextClassName}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
