import { ROLE_LABEL } from '@shared/domain'
import { PasswordSection } from '../components/settings/PasswordSection'
import { Page, PageHeader } from '../components/Page'
import { useProfile } from '../lib/auth'

/** Minha conta: para todas as usuárias (a vendedora não abre Configurações). */
export function AccountPage(): React.JSX.Element {
  const me = useProfile()
  return (
    <Page>
      <PageHeader title="Minha conta" subtitle={`${me.name} · ${ROLE_LABEL[me.role]}`} />
      <PasswordSection />
    </Page>
  )
}
