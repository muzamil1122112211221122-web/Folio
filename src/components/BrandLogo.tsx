import React from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

export const BRAND_LOGO_URL =
  '/assets/aistudio/Gemini_Generated_Image_b4f05f6d47886c6f_d1faad9a.png';

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 22, className = '' }) => (
  <span
    aria-hidden="true"
    style={{ width: size, height: size }}
    className={`relative inline-flex items-center justify-center rounded-[24%] overflow-hidden shrink-0 bg-[#FFCA08] shadow-xs ${className}`}
  >
    <img
      src={BRAND_LOGO_URL}
      alt=""
      draggable={false}
      className="w-full h-full object-cover scale-[1.36] pointer-events-none select-none"
    />
  </span>
);
