import { useState, useEffect } from 'react'
import type { Character } from '../lib/types'

/**
 * รูปตัวละคร: ใช้ avatar ที่กำหนด → ถ้าโหลดไม่ได้ลอง characters/<id>.png → .svg → อีโมจิ
 * ผู้ใช้สามารถวางรูปของตัวเองไว้ที่ public/characters/<id>.png ได้ภายหลัง
 */
export function Avatar({ character, size = 40, ring = false }: { character?: Character; size?: number; ring?: boolean }) {
  const candidates = character
    ? [character.avatar, `characters/${character.id}.png`, `characters/${character.id}.svg`].filter(
        (v, i, a): v is string => !!v && a.indexOf(v) === i,
      )
    : []
  const [idx, setIdx] = useState(0)
  useEffect(() => setIdx(0), [character?.avatar, character?.id])
  const src = candidates[idx]
  const style = {
    width: size,
    height: size,
    fontSize: size * 0.5,
    background: character?.color ?? '#888',
    boxShadow: ring ? `0 0 0 2px var(--bg), 0 0 0 4px ${character?.color ?? '#888'}` : undefined,
  }
  return (
    <span className="avatar" style={style} title={character?.name}>
      {src ? (
        <img src={src} alt={character?.name} onError={() => setIdx((i) => i + 1)} draggable={false} />
      ) : (
        <span>{character?.emoji ?? '💬'}</span>
      )}
    </span>
  )
}
