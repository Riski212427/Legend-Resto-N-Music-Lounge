import React from 'react';
import { RESTO_INFO, RESTO_LOGO_URL } from '../data/restoInfo';

type BrandLogoSize = 'xs' | 'sm' | 'md' | 'lg';

interface BrandLogoProps {
  size?: BrandLogoSize;
  className?: string;
}

const SIZE_CLASSES: Record<BrandLogoSize, string> = {
  xs: 'h-6 w-auto',
  sm: 'h-7 sm:h-8 w-auto',
  md: 'h-9 sm:h-10 w-auto',
  lg: 'h-14 sm:h-16 w-auto',
};

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 'sm', className = '' }) => {
  return (
    <img
      src={RESTO_LOGO_URL}
      alt={RESTO_INFO.name}
      className={`${SIZE_CLASSES[size]} object-contain block select-none shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.28)] ${className}`}
      draggable={false}
    />
  );
};
