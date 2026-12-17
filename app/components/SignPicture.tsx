import type { ShapeId } from '../lib/handShapes';
import { artElements, signArt } from '../lib/signArt';

/** A clear drawn picture of a built-in hand shape. */
export function SignPicture({ shape, size = 84, label }: { shape: ShapeId; size?: number; label?: string }) {
  const rot = signArt(shape).rotate;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className="shrink-0 rounded-2xl bg-[var(--well)]"
    >
      <g transform={rot ? `rotate(${rot} 50 55)` : undefined}>
        {artElements(shape).map(({ tag: Tag, attrs }, i) => (
          <Tag key={i} {...Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()), v]))} />
        ))}
      </g>
    </svg>
  );
}
