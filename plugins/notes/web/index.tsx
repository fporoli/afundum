import { lazy } from 'react';
import { defineWebPlugin, EditIcon } from '@apensum/web/plugin';
import { NOTES_TEXTS, NOTES_INFORMAL } from './texts';

const Notes = lazy(() => import('./Notes'));

// Everything the plugin adds to the web app is declared here (docs/PLUGINS.md): its texts and one page in
// the core's "Personal" navbar group, shown to whoever holds `nav.notes` (the module switched on).
export default defineWebPlugin({
  id: 'notes',
  texts: NOTES_TEXTS,
  informalTexts: NOTES_INFORMAL,
  // What it encrypts and how, for Organization settings -> What is encrypted how (docs/VAULT.md).
  encryptedFields: [
    { id: 'notes.private', module: 'notes', level: 'e2e', label: 'notes.encryption.private', why: 'notes.encryption.private.why' },
  ],
  // A note shared with someone: the bell opens the Notes page.
  notificationSections: { 'notes.notes': 'notes' },
  pages: [
    {
      section: 'notes',
      hash: '#/notes',
      object: 'nav.notes',
      nav: { group: 'personal', label: 'nav.notes', icon: <EditIcon fontSize="small" />, color: '#eab308' },
      render: ({ orgId, userId, authHeaders }) => <Notes orgId={orgId} userId={userId} authHeaders={authHeaders} />,
    },
  ],
});
