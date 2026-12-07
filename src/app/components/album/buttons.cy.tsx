import { useConnectionStore } from '@/service/connection'
import { usePlayerStore } from '@/store/player.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'
import { SingleAlbum } from '@/types/responses/album'
import { ISong } from '@/types/responses/song'
import { AlbumButtons } from './buttons'

describe('Album header: Start radio button', () => {
  beforeEach(() => {
    useConnectionStore.setState({ unreachable: null })
    useRimelightSettings.getState().set({ autoDj: false })
    usePlayerStore.getState().actions.setSongList([], 0)
    usePlayerStore.getState().actions.setPlayingState(false)
    cy.mockCoverArt()
    cy.mockSongStream()
  })

  it('starts radio from the album: replaces the queue and plays', () => {
    cy.fixture('albums/album').then((album: Omit<SingleAlbum, 'song'>) => {
      cy.fixture('songs/random').then((songs: ISong[]) => {
        cy.intercept('/rest/getSimilarSongs**', {
          'subsonic-response': {
            status: 'ok',
            version: '1.16.1',
            similarSongs: { song: songs },
          },
        }).as('similar')

        cy.mount(
          <AlbumButtons
            album={{ ...album, song: songs.slice(0, 2) } as SingleAlbum}
            showInfoButton={false}
          />,
        )

        cy.getByTestId('header-start-radio')
          .should('be.visible')
          .and('not.be.disabled')
          .click()

        cy.wait('@similar')
          .its('request.url')
          .should('include', `id=${album.id}`)
        cy.wrap(null).should(() => {
          const state = usePlayerStore.getState()
          expect(state.songlist.currentList.map((s) => s.id)).to.deep.equal(
            songs.map((s) => s.id),
          )
          expect(state.playerState.isPlaying).to.equal(true)
          expect(useRimelightSettings.getState().autoDj).to.equal(true)
        })
      })
    })
  })

  it('is disabled while the server is unreachable, and works again after', () => {
    cy.fixture('albums/album').then((album: Omit<SingleAlbum, 'song'>) => {
      cy.mount(
        <AlbumButtons
          album={{ ...album, song: [] } as SingleAlbum}
          showInfoButton={false}
        />,
      )

      cy.getByTestId('header-start-radio').should('not.be.disabled')
      cy.wrap(null).then(() =>
        useConnectionStore.setState({
          unreachable: { since: Date.now(), reason: 'playback' },
        }),
      )
      cy.getByTestId('header-start-radio').should('be.disabled')
      cy.wrap(null).then(() => useConnectionStore.setState({ unreachable: null }))
      cy.getByTestId('header-start-radio').should('not.be.disabled')
    })
  })
})
