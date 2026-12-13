import { XIcon } from 'lucide-react'
import { ToastContainer as Container } from 'react-toastify'
import { cn } from '@/lib/utils'
import { toastColors } from '@/utils/toastColors'

/**
 * The pop-ups at the top centre: frosted pills like the "Continue here" pill
 * at the bottom (plain glass; errors with a light red tint), in every theme.
 */
export function ToastContainer() {
  return (
    <Container
      toastClassName={(context) => {
        const type = context?.type === 'error' ? 'error' : 'default'

        return cn(
          toastColors[type],
          'cp-toast relative flex w-fit max-w-full items-center gap-1 overflow-hidden rounded-full py-1 pl-4 pr-1.5 font-sans',
        )
      }}
      bodyClassName="flex items-center py-1.5 pr-1 text-[13px] font-medium leading-5"
      pauseOnHover={false}
      pauseOnFocusLoss={false}
      position="top-center"
      stacked={true}
      newestOnTop={true}
      autoClose={5000}
      closeButton={(props) => (
        <button
          type="button"
          onClick={props.closeToast}
          aria-label={props.ariaLabel}
          className="flex size-7 shrink-0 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white"
        >
          <XIcon className="size-4" />
        </button>
      )}
    />
  )
}
