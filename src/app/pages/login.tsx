import { AppTitle } from '@/app/components/header/app-title'
import { LiquidBackdrop } from '@/app/components/liquid/backdrop'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { LoginForm } from '@/app/components/login/form'

export default function Login() {
  // Liquid Glass (0.7.0): a soft colour canvas with the login card as glass;
  // no title bar strip, the title floats.
  const liquid = useIsLiquid()

  return (
    <div className="flex flex-col w-screen h-screen relative">
      {liquid && (
        <>
          <LiquidBackdrop />
          <div aria-hidden className="lg-login-fields" />
        </>
      )}
      <header
        className={
          liquid
            ? 'w-full flex items-center justify-center h-header px-4 fixed top-0 right-0 left-0 z-20 bg-transparent electron-drag'
            : 'w-full flex items-center justify-center h-header px-4 fixed top-0 right-0 left-0 z-20 bg-background border-b electron-drag'
        }
      >
        <AppTitle />
      </header>
      <main className="flex flex-col w-full h-full justify-center items-center">
        <LoginForm />
      </main>
    </div>
  )
}
