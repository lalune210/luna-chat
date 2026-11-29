import { useEffect } from 'react'
import { useRoute } from './lib/router'
import { useSettings } from './lib/settings'
import { Sidebar } from './components/Sidebar'
import { ChatView } from './views/ChatView'
import { NotesView } from './views/NotesView'
import { CharactersView, CharacterEditor } from './views/CharactersView'
import { SettingsView } from './views/SettingsView'
import { HomeView } from './views/HomeView'
import { Toasts } from './components/Toast'

const TABS: [string, string, string][] = [
  ['', '💬', 'แชท'],
  ['notes', '📚', 'บันทึก'],
  ['characters', '🎭', 'ตัวละคร'],
  ['settings', '⚙️', 'ตั้งค่า'],
]

export default function App() {
  const { parts, query } = useRoute()
  const settings = useSettings()
  const [section, id] = parts

  useEffect(() => {
    const root = document.documentElement
    const apply = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
      root.dataset.theme = dark ? 'dark' : 'light'
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#141726' : '#f6f4fb')
    }
    apply()
    root.style.fontSize = 16 * settings.fontScale + 'px'
    const mq = matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [settings.theme, settings.fontScale])

  let main
  if (section === 'chat' && id) main = <ChatView chatId={id} />
  else if (section === 'notes') main = <NotesView openId={id} chatFilter={query.get('chat') ?? undefined} />
  else if (section === 'characters' && id) main = <CharacterEditor id={id} />
  else if (section === 'characters') main = <CharactersView />
  else if (section === 'settings') main = <SettingsView />
  else main = <HomeView />

  const isHome = !section
  const inChat = section === 'chat'
  const activeTab = section === 'chat' ? '' : section ?? ''

  return (
    <div className={'app' + (isHome ? ' at-home' : '') + (inChat ? ' in-chat' : '')}>
      <div className="side-col">
        <Sidebar activeChatId={inChat ? id : undefined} />
        <nav className="side-nav">
          {TABS.slice(1).map(([path, icon, label]) => (
            <a key={path} href={'#/' + path} className={activeTab === path ? 'on' : ''}>
              {icon} {label}
            </a>
          ))}
        </nav>
      </div>
      <main className="main-col">{main}</main>
      {!inChat && (
        <nav className="tabbar">
          {TABS.map(([path, icon, label]) => (
            <a key={path} href={'#/' + path} className={activeTab === path ? 'on' : ''}>
              <span>{icon}</span>
              <small>{label}</small>
            </a>
          ))}
        </nav>
      )}
      <Toasts />
    </div>
  )
}
