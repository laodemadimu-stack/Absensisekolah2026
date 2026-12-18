import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

interface BarcodeSvgProps {
  value: string;
  height?: number;
  className?: string;
}

export function BarcodeSvg({
  value,
  height = 44,
  className = '',
}: BarcodeSvgProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!svgRef.current || !value.trim()) return;
    try {
      JsBarcode(svgRef.current, value.trim(), {
        format: 'CODE128',
        lineColor: '#0B2545',
        width: 1.7,
        height,
        displayValue: true,
        fontSize: 12,
        font: 'JetBrains Mono, monospace',
        textMargin: 3,
        margin: 4,
      });
    } catch {
      // Fallback jika karakter tidak valid untuk Code128
    }
  }, [value, height]);

  return (
    <svg
      ref={svgRef}
      aria-label={`Barcode NIS ${value}`}
      className={`max-w-full h-auto ${className}`}
    />
  );
}
