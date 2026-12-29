import { Fragment, useEffect, useRef } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { Lockup } from '../components/Logo'
import { Icon, type IconName } from '../components/Icon'
import { Button } from '../components/Button'
import { ROLE_LABEL } from '@shared/domain'
import { useAuth, useProfile } from '../lib/auth'
import { useContentScroll } from '../lib/useContentScroll'

type NavItem = { to: string; label: string; icon: IconName; ownerOnly?: boolean }

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Dia a dia',
    items: [
      { to: '/', label: 'Início', icon: 'home' },
      { to: '/vendas', label: 'Vendas', icon: 'receipt' },
      { to: '/pecas', label: 'Peças', icon: 'pieces' },
      { to: '/cadastrar', label: 'Cadastrar peça', icon: 'add', ownerOnly: true },
      { to: '/movimentacoes', label: 'Movimentações', icon: 'movements' }
    ]
  },
  {
    group: 'Gestão',
    items: [
      { to: '/financeiro', label: 'Financeiro', icon: 'finance', ownerOnly: true },
      { to: '/clientes', label: 'Clientes', icon: 'people', ownerOnly: true },
      { to: '/relatorios', label: 'Relatórios', icon: 'reports', ownerOnly: true }
    ]
  }
]

/** Permite quebrar a linha depois de . _ - @ (nomes vindos do e-mail), não no meio da palavra. */
function breakable(text: string): React.ReactNode[] {
  return text.split(/(?<=[._@-])/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ))
}

export function AppShell(): React.JSX.Element {
  const navigate = useNavigate()
  const profile = useProfile()
  const { signOut } = useAuth()
  const { pathname } = useLocation()
  const navRef = useRef<HTMLElement>(null)
  const contentRef = useRef<HTMLElement>(null)
  useContentScroll(contentRef)
  // No celular o menu rola de lado: a tela aberta precisa aparecer marcada nele.
  useEffect(() => {
    navRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [pathname])
  const isOwner = profile.role === 'dona'
  const nav = NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => isOwner || !i.ownerOnly)
  })).filter((g) => g.items.length > 0)
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar__brand">
          <Lockup size={36} />
        </div>
        {/* A ação mais frequente fica sempre à vista. */}
        <div className="sidebar__cta">
          <Button variant="primary" icon="sale" block onClick={() => navigate('/vender')}>
            <span className="cta-long">Registrar venda</span>
            <span className="cta-short">Vender</span>
          </Button>
        </div>
        <nav ref={navRef} className="sidebar__nav" aria-label="Menu principal">
          {nav.map((g) => (
            <div key={g.group}>
              <div className="sidebar__group-label">{g.group}</div>
              {g.items.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.to === '/'} className="nav-link">
                  <Icon name={item.icon} />
                  {item.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar__footer">
          {/* Dona: Configurações (com a própria senha lá dentro). Vendedora: só a conta dela. */}
          <NavLink
            to={isOwner ? '/configuracoes' : '/conta'}
            className="nav-link"
            style={{ margin: '0 calc(-1 * var(--s5))' }}
            aria-label={isOwner ? 'Configurações' : 'Minha conta'}
          >
            <Icon name="settings" />
            <span className="nav-link__label">{isOwner ? 'Configurações' : 'Minha conta'}</span>
          </NavLink>
          <div className="sidebar__user">
            <div className="sidebar__user-name">{breakable(profile.name)}</div>
            <div className="sidebar__user-role">{ROLE_LABEL[profile.role]}</div>
            <button type="button" className="sidebar__logout" onClick={() => void signOut()}>
              Sair
            </button>
          </div>
        </div>
      </aside>
      <main ref={contentRef} className="content" id="conteudo">
        <Outlet />
      </main>
    </div>
  )
}
