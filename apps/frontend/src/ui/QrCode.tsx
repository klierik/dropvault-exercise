import { Image, Skeleton } from '@mantine/core';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

/** QR code of `value` (a receipt id), rendered in the browser; nothing is sent anywhere. */
export function QrCode({ value, size = 200 }: { value: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { width: size, margin: 1 }).then((url) => live && setSrc(url));
    return () => {
      live = false;
    };
  }, [value, size]);
  if (!src) return <Skeleton width={size} height={size} />;
  return <Image src={src} w={size} h={size} alt="Receipt QR code" />;
}
