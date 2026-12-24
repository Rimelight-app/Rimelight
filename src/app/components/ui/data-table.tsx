import {
  ColumnFiltersState,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  PaginationState,
  Row,
  RowData,
  SortingFn,
  SortingState,
  Table,
  useReactTable,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import clsx from 'clsx'
import { XIcon } from 'lucide-react'
import {
  Fragment,
  MouseEvent,
  memo,
  TouchEvent,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { isMacOs } from 'react-device-detect'
import { useHotkeys } from 'react-hotkeys-hook'
import { PlaylistOptions } from '@/app/components/playlist/options'
import { SongMenuOptions } from '@/app/components/song/menu-options'
import { SelectedSongsMenuOptions } from '@/app/components/song/selected-options'
import { Button } from '@/app/components/ui/button'
import { DataTablePagination } from '@/app/components/ui/data-table-pagination'
import { Input } from '@/app/components/ui/input'
import { useEntryState } from '@/app/hooks/use-entry-state'
import { useTranslation } from '@/i18n'
import { ColumnFilter } from '@/types/columnFilter'
import { ColumnDefType } from '@/types/react-table/columnDef'
import { Playlist } from '@/types/responses/playlist'
import { ISong } from '@/types/responses/song'
import { MouseButton } from '@/utils/browser'
import { computeMultiSelectedRows } from '@/utils/dataTable'
import { observeScrollTop, withLead } from '@/utils/scroll-top'
import { AlbumDiscNumber } from '../album/disc-number'
import { RowHandlers, TABLE_ROW_SIZES, TableRow } from './data-table-row'

const MemoTableRow = memo(TableRow) as typeof TableRow

declare module '@tanstack/react-table' {
  interface TableMeta<TData extends RowData> {
    handlePlaySong: ((row: Row<TData>) => void) | undefined
  }
  interface SortingFns {
    customSortFn: SortingFn<unknown>
  }
}

type DiscNumber = {
  discNumber: number
}

interface DataTableProps<TData, TValue> {
  columns: ColumnDefType<TData, TValue>[]
  data: TData[]
  handlePlaySong?: (row: Row<TData>) => void
  columnFilter?: ColumnFilter[]
  showPagination?: boolean
  showSearch?: boolean
  searchColumn?: string
  noRowsMessage?: string
  allowRowSelection?: boolean
  showContextMenu?: boolean
  showHeader?: boolean
  showDiscNumber?: boolean
  variant?: 'classic' | 'modern'
  dataType?: 'song' | 'artist' | 'playlist' | 'radio' | 'genre'
  onRowClick?: (row: Row<TData>) => void
  enableVirtualization?: boolean
}

let isTap = false
let tapTimeout: NodeJS.Timeout

function handleTouchStart() {
  isTap = true
  tapTimeout = setTimeout(() => {
    isTap = false
  }, 500)
}

function handleTouchMove() {
  isTap = false
}

function handleTouchCancel() {
  clearTimeout(tapTimeout)
  isTap = false
}

export function DataTable<TData, TValue>({
  columns,
  data,
  handlePlaySong,
  columnFilter,
  showPagination = false,
  showSearch = false,
  searchColumn,
  noRowsMessage = 'No results.',
  allowRowSelection = true,
  showContextMenu = true,
  showHeader = true,
  showDiscNumber = false,
  variant = 'classic',
  dataType = 'song',
  onRowClick,
  enableVirtualization = false,
}: DataTableProps<TData, TValue>) {
  const { t } = useTranslation()
  // Stable between renders (0.7.1): new columns every render made the table
  // rebuild every row and cell on every frame of a scroll.
  const newColumns = useMemo(
    () =>
      columns.filter((column) => {
        return columnFilter?.includes(column.id as ColumnFilter)
      }),
    [columns, columnFilter],
  )

  // Order, filter and page come back with Back and Forward (0.7.5).
  const view = `table-${dataType}`
  const [columnSearch, setColumnSearch] = useEntryState<ColumnFiltersState>(
    `${view}-filter`,
    [],
  )
  const [sorting, setSorting] = useEntryState<SortingState>(`${view}-sort`, [])
  const [pagination, setPagination] = useEntryState<PaginationState>(
    `${view}-page`,
    { pageIndex: 0, pageSize: 10 },
  )
  const [rowSelection, setRowSelection] = useState({})
  const [lastRowSelected, setLastRowSelected] = useState<number | null>(null)

  const selectedRows = useMemo(
    () => Object.keys(rowSelection).map(Number),
    [rowSelection],
  )
  const isRowSelected = useCallback(
    (rowIndex: number) => selectedRows.includes(rowIndex),
    [selectedRows],
  )
  const isPrevRowSelected = useCallback(
    (rowIndex: number) => isRowSelected(rowIndex - 1),
    [isRowSelected],
  )
  const isNextRowSelected = useCallback(
    (rowIndex: number) => isRowSelected(rowIndex + 1),
    [isRowSelected],
  )

  const table = useReactTable({
    data,
    columns: columnFilter ? newColumns : columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: showPagination ? getPaginationRowModel() : undefined,
    onPaginationChange: setPagination,
    onColumnFiltersChange: setColumnSearch,
    getFilteredRowModel: showSearch ? getFilteredRowModel() : undefined,
    onSortingChange: setSorting,
    getSortedRowModel: getSortedRowModel(),
    onRowSelectionChange: setRowSelection,
    enableSorting: true,
    sortingFns: {
      customSortFn: (rowA, rowB, columnId) => {
        return rowA.original[columnId].localeCompare(rowB.original[columnId])
      },
    },
    meta: {
      handlePlaySong,
    },
    state: {
      columnFilters: columnSearch,
      sorting,
      rowSelection,
      pagination,
    },
  })

  const { rows } = table.getRowModel()

  const selectAllShortcut = useCallback(
    (state = true) => {
      if (allowRowSelection) {
        table.toggleAllRowsSelected(state)
      }
    },
    [allowRowSelection, table],
  )

  useHotkeys('mod+a', () => selectAllShortcut(), {
    preventDefault: true,
    enabled: !table.getIsAllRowsSelected(),
  })

  useHotkeys('esc', () => selectAllShortcut(false), {
    preventDefault: true,
    enabled: table.getIsAllRowsSelected() || table.getIsSomeRowsSelected(),
  })

  const inputValue =
    searchColumn !== undefined
      ? (table.getColumn(searchColumn || '')?.getFilterValue() as string)
      : undefined

  const discIndexes = useMemo(() => {
    const uniqueIndices: number[] = []
    const seen = new Set<number>()

    if (!showDiscNumber) {
      return {
        uniqueIndices,
        seen,
      }
    }

    rows.forEach(({ original }, index) => {
      const item = original as DiscNumber
      if (!('discNumber' in item)) return

      if (!seen.has(item.discNumber)) {
        seen.add(item.discNumber)
        uniqueIndices.push(index)
      }
    })

    return {
      uniqueIndices,
      seen,
    }
  }, [rows, showDiscNumber])

  const isSingleDisk = discIndexes.seen.size <= 1
  const discNumberIndexes = discIndexes.uniqueIndices

  const tableContainerRef = useRef<HTMLDivElement>(null)
  // The scroll area the virtual rows follow. undefined: not looked up yet
  // (first render); null: the table isn't inside a scroll area. It is looked
  // up in a layout effect, which re-renders before the first paint, so the
  // first render draws no rows instead of every row (a 10 000-song playlist
  // used to freeze the app for minutes).
  const [scrollElement, setScrollElement] = useState<
    HTMLElement | null | undefined
  >(undefined)

  useLayoutEffect(() => {
    if (enableVirtualization && tableContainerRef.current) {
      const parent = tableContainerRef.current.closest(
        '[data-radix-scroll-area-viewport]',
      ) as HTMLElement | null
      setScrollElement(parent)
    }
  }, [enableVirtualization])

  // 'none' only for the render before the scroll area is known.
  const rowMode = !enableVirtualization
    ? 'all'
    : scrollElement === undefined
      ? 'none'
      : scrollElement
        ? 'virtual'
        : 'all'

  const rangeExtractor = useMemo(
    () => withLead(() => scrollElement ?? null, () => TABLE_ROW_SIZES.DEFAULT),
    [scrollElement],
  )
  const virtualizer = useVirtualizer({
    count: enableVirtualization ? rows.length : 0,
    getScrollElement: () => scrollElement ?? null,
    estimateSize: (index) => {
      if (
        showDiscNumber &&
        !isSingleDisk &&
        discNumberIndexes.includes(index)
      ) {
        return TABLE_ROW_SIZES.WITH_DISK
      }
      return TABLE_ROW_SIZES.DEFAULT
    },
    overscan: 10,
    observeElementOffset: observeScrollTop,
    rangeExtractor,
  })

  const virtualRows = virtualizer.getVirtualItems()

  // A row's menu is built when it opens (0.7.1), so the selection it shows
  // (one song or the selected ones) is the one at that moment.
  const getContextMenuOptions = useCallback(
    (row: Row<TData>) => {
      if (!showContextMenu) return undefined

      if (dataType === 'song') {
        if (table.getIsSomeRowsSelected() || table.getIsAllRowsSelected()) {
          return (
            <SelectedSongsMenuOptions
              table={table as unknown as Table<ISong>}
            />
          )
        } else {
          return (
            <SongMenuOptions
              variant="context"
              index={row.index}
              song={row.original as ISong}
            />
          )
        }
      }

      if (dataType === 'playlist') {
        return (
          <PlaylistOptions
            variant="context"
            playlist={row.original as Playlist}
            showPlay={true}
          />
        )
      }

      return undefined
    },
    [dataType, showContextMenu, table],
  )

  const handleLeftClick = useCallback(
    (e: MouseEvent<HTMLDivElement>, row: Row<TData>) => {
      if (!allowRowSelection) return

      // Check the correct key depending on the OS (Meta for macOS, Ctrl for others)
      const isMultiSelectKey = isMacOs ? e.metaKey : e.ctrlKey

      if (isMultiSelectKey) {
        row.toggleSelected()
        setLastRowSelected(row.index)
        return
      }

      if (e.shiftKey && lastRowSelected !== null) {
        const selectedRowsUpdater = computeMultiSelectedRows(
          lastRowSelected,
          row.index,
        )
        table.setRowSelection(selectedRowsUpdater)
        return
      }

      // Deselect all rows, except current one
      table.setRowSelection({
        [row.index]: true,
      })
      setLastRowSelected(row.index)
    },
    [allowRowSelection, lastRowSelected, table],
  )

  const handleRightClick = useCallback(
    (row: Row<TData>) => {
      if (!allowRowSelection) return

      const hasSelectedRows = selectedRows.length > 0
      const isSelected = isRowSelected(row.index)

      if (hasSelectedRows && !isSelected) {
        table.resetRowSelection()
      }

      row.toggleSelected(true)
      setLastRowSelected(row.index)
    },
    [allowRowSelection, isRowSelected, selectedRows.length, table],
  )

  const handleClicks = useCallback(
    (e: MouseEvent<HTMLDivElement>, row: Row<TData>) => {
      if (e.nativeEvent.button === MouseButton.Left) {
        if (onRowClick) {
          onRowClick(row)
        } else {
          handleLeftClick(e, row)
        }
      }
      if (e.nativeEvent.button === MouseButton.Right) {
        handleRightClick(row)
      }
    },
    [handleLeftClick, handleRightClick, onRowClick],
  )

  const handleRowDbClick = useCallback(
    (e: MouseEvent<HTMLDivElement>, row: Row<TData>) => {
      if (handlePlaySong) {
        e.stopPropagation()
        handlePlaySong(row)
      }
    },
    [handlePlaySong],
  )

  const handleRowTap = useCallback(
    (e: TouchEvent<HTMLDivElement>, row: Row<TData>) => {
      clearTimeout(tapTimeout)
      if (isTap && handlePlaySong) {
        e.stopPropagation()
        handlePlaySong(row)
      }
    },
    [handlePlaySong],
  )

  const rowHandlers = useMemo<RowHandlers<TData>>(
    () => ({
      onClick: handleClicks,
      onDoubleClick: handleRowDbClick,
      onTouchStart: handleTouchStart,
      onTouchMove: handleTouchMove,
      onTouchEnd: handleRowTap,
      onTouchCancel: handleTouchCancel,
    }),
    [handleClicks, handleRowDbClick, handleRowTap],
  )
  const rowMenu =
    showContextMenu && (dataType === 'song' || dataType === 'playlist')
      ? getContextMenuOptions
      : undefined

  function handleDiscNumber(index: number) {
    return showDiscNumber && !isSingleDisk && discNumberIndexes.includes(index)
  }

  function handleDiscNumberValue(row: Row<TData>) {
    if (!handleDiscNumber(row.index)) return undefined

    return (row.original as DiscNumber).discNumber
  }

  return (
    <>
      {showSearch && searchColumn && (
        <div className="flex items-center mb-3" data-testid="table-search">
          <div className="w-72 relative">
            <Input
              autoFocus
              className="glass-chip h-9 rounded-full border-white/10 pl-4 text-[13px] placeholder:text-white/50 focus-visible:ring-1 focus-visible:ring-white/30 focus-visible:ring-offset-0"
              placeholder={t('sidebar.search')}
              value={inputValue ?? ''}
              onChange={(event) =>
                table
                  .getColumn(searchColumn)
                  ?.setFilterValue(event.target.value)
              }
              autoCorrect="false"
              autoCapitalize="false"
              spellCheck="false"
            />
            {inputValue !== '' && inputValue !== undefined && (
              <Button
                variant="ghost"
                size="icon"
                className="absolute right-1.5 top-1.5 w-6 h-6 rounded-full"
                onClick={() =>
                  table.getColumn(searchColumn)?.setFilterValue('')
                }
              >
                <XIcon className="w-4 h-4" />
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="glass-panel rounded-[20px] p-2">
        <div
          className={clsx(
            'relative w-full overflow-hidden rounded-md cursor-default caption-bottom text-sm',
            'bg-transparent',
          )}
          data-testid="data-table"
          role="table"
        >
          {showHeader && (
            <div>
              {table.getHeaderGroups().map((headerGroup) => (
                <div
                  key={headerGroup.id}
                  className={clsx(
                    'w-full flex flex-row border-b border-white/[0.06] mb-1',
                  )}
                  role="row"
                >
                  {headerGroup.headers.map((header) => {
                    const columnDef = header.column
                      .columnDef as ColumnDefType<TData>

                    return (
                      <div
                        key={header.id}
                        className={clsx(
                          'p-2 h-10 flex items-center justify-start align-middle text-[12px] font-medium text-white/50 [&:has([role=checkbox])]:pr-4',
                          columnDef.className,
                        )}
                        style={columnDef.style}
                        role="columnheader"
                      >
                        {header.isPlaceholder
                          ? null
                          : flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )}
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          )}
          <div className="[&_div:last-child]:border-0" ref={tableContainerRef}>
            <div className="w-full h-full overflow-hidden">
              {rows?.length ? (
                rowMode === 'none' ? null : rowMode === 'virtual' ? (
                  <div
                    style={{
                      height: `${virtualizer.getTotalSize()}px`,
                      width: '100%',
                      position: 'relative',
                    }}
                  >
                    {virtualRows.map((virtualRow) => {
                      const row = rows[virtualRow.index]
                      const index = virtualRow.index
                      const discNumber = handleDiscNumberValue(row)

                      return (
                        <div
                          key={row.id}
                          ref={virtualizer.measureElement}
                          data-index={virtualRow.index}
                          style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            width: '100%',
                            transform: `translateY(${virtualRow.start}px)`,
                          }}
                        >
                          <Fragment>
                            {discNumber && (
                              <AlbumDiscNumber>
                                {t('album.table.discNumber', {
                                  number: discNumber,
                                })}
                              </AlbumDiscNumber>
                            )}
                            <MemoTableRow
                              index={index}
                              row={row}
                              contextMenu={rowMenu}
                              handlers={rowHandlers}
                              isPrevRowSelected={isPrevRowSelected}
                              isNextRowSelected={isNextRowSelected}
                              variant={variant}
                              dataType={dataType}
                              clickable={!!onRowClick}
                            />
                          </Fragment>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  rows.map((row, index) => {
                    const discNumber = handleDiscNumberValue(row)

                    return (
                      <Fragment key={row.id}>
                        {discNumber && (
                          <AlbumDiscNumber>
                            {t('album.table.discNumber', {
                              number: discNumber,
                            })}
                          </AlbumDiscNumber>
                        )}
                        <MemoTableRow
                          index={index}
                          row={row}
                          contextMenu={rowMenu}
                          handlers={rowHandlers}
                          isPrevRowSelected={isPrevRowSelected}
                          isNextRowSelected={isNextRowSelected}
                          variant={variant}
                          dataType={dataType}
                          clickable={!!onRowClick}
                        />
                      </Fragment>
                    )
                  })
                )
              ) : (
                <div role="row">
                  <div
                    className="flex h-24 items-center justify-center p-2"
                    role="cell"
                  >
                    {noRowsMessage}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {showPagination && <DataTablePagination table={table} />}
    </>
  )
}
