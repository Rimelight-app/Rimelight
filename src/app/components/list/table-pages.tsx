import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
} from 'lucide-react'
import { Button } from '@/app/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/app/components/ui/select'
import { useTranslation } from '@/i18n'

interface TablePagesProps {
  /** The page shown, from 0. */
  index: number
  /** Rows on a page. */
  size: number
  pages: number
  setIndex: (index: number) => void
  setSize: (size: number) => void
}

/** Below a table that is shown in pages. */
export function TablePages({
  index,
  size,
  pages,
  setIndex,
  setSize,
}: TablePagesProps) {
  const { t } = useTranslation()

  return (
    <div className="flex items-center justify-end mt-4">
      <div className="flex items-center space-x-6 lg:space-x-8">
        <div className="flex items-center space-x-2">
          <p className="text-sm font-medium">
            {t('table.pagination.rowsPerPage')}
          </p>
          <Select
            value={`${size}`}
            onValueChange={(value) => setSize(Number(value))}
          >
            <SelectTrigger
              className="h-8 w-[70px]"
              aria-label={t('table.pagination.rowsPerPage')}
            >
              <SelectValue placeholder={size} />
            </SelectTrigger>
            <SelectContent side="top">
              {[10, 20, 30, 40, 50].map((pageSize) => (
                <SelectItem key={pageSize} value={`${pageSize}`}>
                  {pageSize}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center justify-center text-sm font-medium">
          {t('table.pagination.currentPage', {
            currentPage: index + 1,
            totalPages: pages,
          })}
        </div>
        <div className="flex items-center space-x-2">
          <Button
            variant="outline"
            className="hidden h-8 w-8 p-0 lg:flex"
            onClick={() => setIndex(0)}
            disabled={index <= 0}
          >
            <span className="sr-only">
              {t('table.pagination.screenReader.firstPage')}
            </span>
            <ChevronsLeftIcon className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            className="h-8 w-8 p-0"
            onClick={() => setIndex(index - 1)}
            disabled={index <= 0}
          >
            <span className="sr-only">
              {t('table.pagination.screenReader.previousPage')}
            </span>
            <ChevronLeftIcon className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            className="h-8 w-8 p-0"
            onClick={() => setIndex(index + 1)}
            disabled={index >= pages - 1}
          >
            <span className="sr-only">
              {t('table.pagination.screenReader.nextPage')}
            </span>
            <ChevronRightIcon className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            className="hidden h-8 w-8 p-0 lg:flex"
            onClick={() => setIndex(pages - 1)}
            disabled={index >= pages - 1}
          >
            <span className="sr-only">
              {t('table.pagination.screenReader.lastPage')}
            </span>
            <ChevronsRightIcon className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}
