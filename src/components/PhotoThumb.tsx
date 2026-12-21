import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';

/** 顯示縮圖（列表用縮圖即可，不載入原圖） */
export function PhotoThumb({ photoId }: { photoId?: string }) {
  const photo = useLiveQuery(() => (photoId ? db.photos.get(photoId) : undefined), [photoId]);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!photo?.thumb) return setUrl(undefined);
    const u = URL.createObjectURL(photo.thumb);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);
  return url ? <img className="thumb" src={url} alt="" /> : <div className="thumb" />;
}
