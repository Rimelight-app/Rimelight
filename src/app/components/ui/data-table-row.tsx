import { Cell, flexRender, Row } from '@tanstack/react-table'
import clsx from 'clsx'
import {
  MouseEvent,
  memo,
  ReactNode,
  TouchEvent,
  useCallback,
  useMemo,
} from 'react'
import { ContextMenuProvider } from '@/app/components/table/context-menu'
import { usePlayerCurrentSong } from '@/store/player.store'
import { ColumnDefType } from '@/types/react-table/columnDef'

export const TABLE_ROW_SIZES = {
  DEFAULT: 56,
  WITH_DISK: 112,
}

/**
 * The table's event handlers, one stable object for every row (0.7.1): the
 * row binds them to itself. Until 0.7.0 each row got new arrow functions and
 * a newly built menu on every render of the table, so every visible row
 * rendered again on every frame of a scroll.
 */
export interface RowHandlers<TData> {
  onClick: (e: MouseEvent<HTMLDivElement>, row: Row<TData>) => void
  onDoubleClick: (e: MouseEvent<HTMLDivElement>, row: Row<TData>) => void
  onTouchStart: () => void
  onTouchMove: () => void
  onTouchEnd: (e: TouchEvent<HTMLDivElement>, row: Row<TData>) => void
  onTouchCancel: () => void
}

interface RowProps<TData> {
  index: number
  row: Row<TData>
  /** Builds the row's menu when it opens; undefined = no menu. */
  contextMenu?: (row: Row<TData>) => ReactNode
  handlers: RowHandlers<TData>
  isPrevRowSelected: (rowIndex: number) => boolean
  isNextRowSelected: (rowIndex: number) => boolean
  variant?: 'classic' | 'modern'
  dataType?: 'song' | 'artist' | 'playlist' | 'radio' | 'genre'
  clickable?: boolean
}

const MemoContextMenuProvider = memo(ContextMenuProvider)
const MemoTableCell = memo(TableCell) as typeof TableCell

export function TableRow<TData>({
  index,
  row,
  contextMenu,
  handlers,
  dataType,
  clickable,
  isPrevRowSelected,
  isNextRowSelected,
}: RowProps<TData>) {
  const currentSong = usePlayerCurrentSong()

  const isRowSongActive = useMemo(() => {
    if (dataType !== 'song') return false

    // @ts-expect-error row type
    return row.original.id === currentSong.id
  }, [currentSong.id, dataType, row.original])

  const buildMenu = useCallback(
    () => (contextMenu ? contextMenu(row) : null),
    [contextMenu, row],
  )

  return (
    <MemoContextMenuProvider options={contextMenu ? buildMenu : undefined}>
      <div
        onClick={(e) => handlers.onClick(e, row)}
        onDoubleClick={(e) => handlers.onDoubleClick(e, row)}
        onTouchStart={handlers.onTouchStart}
        onTouchMove={handlers.onTouchMove}
        onTouchEnd={(e) => handlers.onTouchEnd(e, row)}
        onTouchCancel={handlers.onTouchCancel}
        onContextMenu={(e) => handlers.onClick(e, row)}
        role="row"
        data-test-id="table-row"
        data-state={row.getIsSelected() && 'selected'}
        className={clsx(
          'group/tablerow w-full flex flex-row transition-colors duration-150',
          row.getIsSelected() && !isPrevRowSelected(index) && 'rounded-t-xl',
          row.getIsSelected() && !isNextRowSelected(index) && 'rounded-b-xl',
          !row.getIsSelected() && 'rounded-xl',
          'hover:bg-white/[0.06] data-[state=selected]:bg-white/[0.11]',
          clickable && 'cursor-pointer',
          isRowSongActive && 'row-active bg-white/[0.08]',
        )}
      >
        {row.getVisibleCells().map((cell) => (
          <MemoTableCell key={cell.id} cell={cell} />
        ))}
      </div>
    </MemoContextMenuProvider>
  )
}

interface TableCellProps<TData, TValue> {
  cell: Cell<TData, TValue>
}

function TableCell<TData, TValue>({ cell }: TableCellProps<TData, TValue>) {
  const columnDef = cell.column.columnDef as ColumnDefType<TData>

  return (
    <div
      key={cell.id}
      className={clsx(
        'p-2 flex flex-row items-center justify-start [&:has([role=checkbox])]:pr-4',
        columnDef.className,
      )}
      style={columnDef.style}
      role="cell"
    >
      {flexRender(cell.column.columnDef.cell, cell.getContext())}
    </div>
  )
}
