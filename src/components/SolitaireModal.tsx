import React, { useState } from 'react';
import { RotateCcw, Spade, Trophy } from 'lucide-react';

interface Card {
  id: string;
  suit: 'A' | 'B' | 'C' | 'D';
  rank: number; // 1..8
  color: 'amber' | 'cyan';
}

const SUIT_META: Record<Card['suit'], { sym: string; color: string; pair: Card['color'] }> = {
  A: { sym: '▲', color: '#ffb000', pair: 'amber' },
  B: { sym: '◆', color: '#ff6b81', pair: 'amber' },
  C: { sym: '▼', color: '#3cc6e8', pair: 'cyan' },
  D: { sym: '●', color: '#38d97c', pair: 'cyan' },
};

function createDeck(): Card[][] {
  const deck: Card[] = [];
  (['A', 'B', 'C', 'D'] as const).forEach((suit) => {
    for (let rank = 1; rank <= 8; rank++) {
      deck.push({
        id: `${suit}-${rank}`,
        suit,
        rank,
        color: SUIT_META[suit].pair,
      });
    }
  });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const cols: Card[][] = [[], [], [], [], [], []];
  deck.forEach((c, idx) => cols[idx % 6].push(c));
  return cols;
}

/**
 * Built-in Zachtronics-style mental reset solitaire ("SHAFT-SOL"):
 * Stack cards 1..8 per suit onto the 4 Penthouse Foundations.
 * Tableau columns stack descending in alternating color groups (Warm ▲◆ vs Cool ▼●).
 * 3 Counterweight Free Cells hold 1 temporary card each.
 */
export const SolitaireModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [columns, setColumns] = useState<Card[][]>(() => createDeck());
  const [freeCells, setFreeCells] = useState<(Card | null)[]>([null, null, null]);
  const [foundations, setFoundations] = useState<Record<Card['suit'], number>>({
    A: 0,
    B: 0,
    C: 0,
    D: 0,
  });
  const [selected, setSelected] = useState<{ src: 'col' | 'cell'; index: number } | null>(null);
  const [moves, setMoves] = useState(0);

  const won =
    foundations.A === 8 && foundations.B === 8 && foundations.C === 8 && foundations.D === 8;

  const reset = () => {
    setColumns(createDeck());
    setFreeCells([null, null, null]);
    setFoundations({ A: 0, B: 0, C: 0, D: 0 });
    setSelected(null);
    setMoves(0);
  };

  const getSelectedCard = (): Card | null => {
    if (!selected) return null;
    if (selected.src === 'cell') return freeCells[selected.index];
    const col = columns[selected.index];
    return col.length > 0 ? col[col.length - 1] : null;
  };

  const removeSelected = (nextCols: Card[][], nextCells: (Card | null)[]) => {
    if (!selected) return;
    if (selected.src === 'cell') nextCells[selected.index] = null;
    else nextCols[selected.index].pop();
  };

  const tryAutoFoundation = (src: 'col' | 'cell', index: number): boolean => {
    const card = src === 'cell' ? freeCells[index] : columns[index][columns[index].length - 1];
    if (!card) return false;
    if (foundations[card.suit] === card.rank - 1) {
      const nextCols = columns.map((c) => [...c]);
      const nextCells = [...freeCells];
      if (src === 'cell') nextCells[index] = null;
      else nextCols[index].pop();
      setColumns(nextCols);
      setFreeCells(nextCells);
      setFoundations({ ...foundations, [card.suit]: card.rank });
      setSelected(null);
      setMoves((m) => m + 1);
      return true;
    }
    return false;
  };

  const handleCellClick = (idx: number) => {
    if (selected) {
      if (selected.src === 'cell' && selected.index === idx) {
        if (!tryAutoFoundation('cell', idx)) setSelected(null);
        return;
      }
      if (!freeCells[idx]) {
        const card = getSelectedCard();
        if (!card) return;
        const nextCols = columns.map((c) => [...c]);
        const nextCells = [...freeCells];
        removeSelected(nextCols, nextCells);
        nextCells[idx] = card;
        setColumns(nextCols);
        setFreeCells(nextCells);
        setSelected(null);
        setMoves((m) => m + 1);
        return;
      }
    }
    if (freeCells[idx]) {
      setSelected({ src: 'cell', index: idx });
    }
  };

  const handleFoundationClick = (suit: Card['suit']) => {
    const card = getSelectedCard();
    if (!card || card.suit !== suit || foundations[suit] !== card.rank - 1) return;
    const nextCols = columns.map((c) => [...c]);
    const nextCells = [...freeCells];
    removeSelected(nextCols, nextCells);
    setColumns(nextCols);
    setFreeCells(nextCells);
    setFoundations({ ...foundations, [suit]: card.rank });
    setSelected(null);
    setMoves((m) => m + 1);
  };

  const handleColClick = (colIdx: number) => {
    const targetCol = columns[colIdx];
    if (!selected) {
      if (targetCol.length > 0) setSelected({ src: 'col', index: colIdx });
      return;
    }
    if (selected.src === 'col' && selected.index === colIdx) {
      if (!tryAutoFoundation('col', colIdx)) setSelected(null);
      return;
    }
    const card = getSelectedCard();
    if (!card) {
      setSelected(null);
      return;
    }
    const topTarget = targetCol[targetCol.length - 1];
    const valid =
      !topTarget || (topTarget.color !== card.color && topTarget.rank === card.rank + 1);
    if (valid) {
      const nextCols = columns.map((c) => [...c]);
      const nextCells = [...freeCells];
      removeSelected(nextCols, nextCells);
      nextCols[colIdx].push(card);
      setColumns(nextCols);
      setFreeCells(nextCells);
      setSelected(null);
      setMoves((m) => m + 1);
    } else if (targetCol.length > 0) {
      setSelected({ src: 'col', index: colIdx });
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-window"
        style={{ width: 'min(640px, 94vw)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-titlebar">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Spade size={14} /> SHAFTSOL.EXE // COUNTERWEIGHT PATIENCE
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn" onClick={reset}>
              <RotateCcw size={11} /> NEW DEAL
            </button>
            <button className="btn" onClick={onClose}>
              CLOSE
            </button>
          </div>
        </div>

        <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12, background: '#0c1218' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-dim)' }}>
            <span>Stack Warm (▲◆) & Cool (▼●) descending in shafts. Click a card twice to send to Rooftop (1→8).</span>
            <strong style={{ color: 'var(--amber)' }}>MOVES: {moves}</strong>
          </div>

          {won && (
            <div
              style={{
                padding: 10,
                background: 'rgba(56, 217, 124, 0.16)',
                border: '1px solid var(--green)',
                color: 'var(--green)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                fontWeight: 700,
              }}
            >
              <Trophy size={16} /> ALL 4 SHAFTS CLEARED IN {moves} MOVES!
            </div>
          )}

          {/* Top Row: 3 Counterweight Free Cells + 4 Rooftop Foundations */}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              {freeCells.map((card, idx) => {
                const isSel = selected?.src === 'cell' && selected.index === idx;
                return (
                  <button
                    key={idx}
                    onClick={() => handleCellClick(idx)}
                    style={{
                      width: 64,
                      height: 54,
                      background: card ? '#1a232e' : '#090e14',
                      border: `1px solid ${isSel ? '#fff' : card ? SUIT_META[card.suit].color : '#293747'}`,
                      color: card ? SUIT_META[card.suit].color : '#425366',
                      fontFamily: 'var(--font-mono)',
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {card ? `${SUIT_META[card.suit].sym} ${card.rank}` : `CW-${idx + 1}`}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              {(['A', 'B', 'C', 'D'] as const).map((suit) => (
                <button
                  key={suit}
                  onClick={() => handleFoundationClick(suit)}
                  style={{
                    width: 64,
                    height: 54,
                    background: foundations[suit] > 0 ? '#18241d' : '#090e14',
                    border: `1px solid ${SUIT_META[suit].color}`,
                    color: SUIT_META[suit].color,
                    fontFamily: 'var(--font-mono)',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {SUIT_META[suit].sym} {foundations[suit]}/8
                </button>
              ))}
            </div>
          </div>

          {/* 6 Vertical Shaft Columns */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 8, minHeight: 270 }}>
            {columns.map((col, cIdx) => (
              <div
                key={cIdx}
                onClick={() => handleColClick(cIdx)}
                style={{
                  background: '#090d12',
                  border: '1px solid #1e2a38',
                  padding: 5,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ fontSize: 9, color: 'var(--text-muted)', textAlign: 'center', marginBottom: 2 }}>
                  SHAFT {cIdx + 1}
                </div>
                {col.map((card, rIdx) => {
                  const isTop = rIdx === col.length - 1;
                  const isSel = isTop && selected?.src === 'col' && selected.index === cIdx;
                  return (
                    <div
                      key={card.id}
                      style={{
                        padding: '5px 6px',
                        background: isSel ? '#2d3b4d' : isTop ? '#1b2633' : '#121922',
                        border: `1px solid ${isSel ? '#fff' : isTop ? SUIT_META[card.suit].color : '#223040'}`,
                        color: SUIT_META[card.suit].color,
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontWeight: 700,
                        fontSize: 12,
                      }}
                    >
                      <span>{SUIT_META[card.suit].sym}</span>
                      <span>F{card.rank}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
