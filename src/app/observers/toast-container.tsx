import { XIcon } from 'lucide-react'
import { ToastContainer as Container } from 'react-toastify'
import { useTranslation } from '@/i18n'
import { cn } from '@/lib/utils'
import { toastColors } from '@/utils/toastColors'

/**
 * The pop-ups at the top centre: frosted pills like the "Continue here" pill
 * at the bottom (plain glass; errors with a light red tint), in every theme.
 */
export function ToastContainer() {
  const { t } = useTranslation()
  return (
    <Container
      toastClassName={(context) => {
        const type = context?.type === 'error' ? 'error' : 'default'

        return cn(
          toastColors[type],
          'cp-toast relative flex w-fit max-w-full items-center overflow-hidden rounded-full py-2.5 pl-[22px] pr-1.5 font-sans text-[13px] font-medium leading-5',
        )
      }}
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
          aria-label={t('rimelight.close')}
          className="-my-1.5 ml-2 flex size-7 shrink-0 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white"
        >
          <XIcon className="size-4" />
        </button>
      )}
    />
  )
}
