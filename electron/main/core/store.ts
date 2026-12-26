import Store, { type Options } from 'electron-store'

export class RimelightStore<
  // biome-ignore lint/suspicious/noExplicitAny: generic record
  T extends Record<string, any> = Record<string, unknown>,
> extends Store<T> {
  constructor(options: Omit<Options<T>, 'cwd'>) {
    super({
      ...options,
      cwd: 'store',
      // A file that lost its content (a power cut) starts over with the
      // defaults. Until 0.7.5 one such file kept the whole app from starting.
      clearInvalidConfig: true,
    })
  }
}
