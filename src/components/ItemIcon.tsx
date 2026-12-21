import { useEffect, useState } from 'react';

interface ItemIconProps {
  src?: string;
  size?: number;
  className?: string;
}

/** 顯示開放授權 SVG 圖示（載入失敗時不顯示，避免出現破圖） */
export function ItemIcon({ src, size = 28, className = '' }: ItemIconProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) return null;

  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      width={size}
      height={size}
      className={className ? `item-icon ${className}` : 'item-icon'}
      style={{ width: size, height: size }}
      onError={() => setFailed(true)}
    />
  );
}
