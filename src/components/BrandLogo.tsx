import React from 'react';

export const BrandLogo: React.FC<{
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
}> = ({ size = 'md', showTagline = false }) => {
  const iconDim = size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-11 w-11' : 'h-9 w-9';
  const titleClass =
    size === 'sm'
      ? 'text-sm'
      : size === 'lg'
        ? 'text-xl'
        : 'text-base';

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <svg
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${iconDim} shrink-0`}
        aria-hidden="true"
      >
        <rect width="40" height="40" rx="11" fill="#0F1B33" />
        <path
          d="M20 9.5C15.3 9.5 11.5 13.3 11.5 18C11.5 23.8 20 31.5 20 31.5C20 31.5 28.5 23.8 28.5 18C28.5 13.3 24.7 9.5 20 9.5Z"
          fill="#0F8F83"
        />
        <circle cx="20" cy="18" r="3.4" fill="#0F1B33" />
      </svg>

      <div className="leading-none">
        <span
          className={`font-display font-extrabold tracking-tight text-[#0F1B33] dark:text-white ${titleClass}`}
        >
          Garupá <span className="font-semibold text-[#0F8F83] dark:text-[#2DD4BF]">Segura</span>
        </span>
        {showTagline && (
          <span className="mt-0.5 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Garupá, Misiones
          </span>
        )}
      </div>
    </div>
  );
};
