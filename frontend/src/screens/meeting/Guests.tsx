import { useMemo } from 'react';
import { allPeople, companyIdOfPerson } from '../../store/selectors';
import { useStore } from '../../store/store';

/**
 * The meeting company's contacts, one per contact (the people list repeats people with several roles):
 * what Add people offers in the New meeting dialog and on the meeting page.
 */
export function useCompanyContacts(companyId: string) {
  const { s } = useStore();
  return useMemo(() => {
    const seen = new Set<string>();
    return allPeople(s)
      .filter((p) => p.contactId && !seen.has(p.contactId) && !!seen.add(p.contactId))
      .filter((p) => !!companyId && companyIdOfPerson(s, p) === companyId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [s, companyId]);
}
