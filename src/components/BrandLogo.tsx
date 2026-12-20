import React from 'react';
import brandLogoWebp from '../assets/images/brand_logo.webp';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

export const BRAND_LOGO_URL = brandLogoWebp;

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 22, className = '' }) => (
  <span
    aria-hidden="true"
    style={{ width: size, height: size }}
    className={`relative inline-flex items-center justify-center rounded-[24%] overflow-hidden shrink-0 bg-[#FFCA08] shadow-xs ${className}`}
  >
    <img
      src={BRAND_LOGO_URL}
      alt=""
      width={size}
      height={size}
      decoding="async"
      draggable={false}
      className="w-full h-full object-cover scale-[1.36] pointer-events-none select-none"
    />
  </span>
);
