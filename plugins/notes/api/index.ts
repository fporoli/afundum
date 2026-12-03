import { defineApiPlugin } from '@apensum/api/plugin';
import { NOTE_KIND, NotesController, noteVaultAccess } from './notes.controller';
import { NOTES_ASSISTANT_TOOLS } from './assistant-tools';
import { notesDemoCompany } from './demo-company';
import { welcomeNewMember } from './welcome';

// Everything the plugin adds to the API is declared here; the core registers it (docs/PLUGINS.md).
export default defineApiPlugin({
  id: 'notes',
  controllers: [NotesController],
  // The AI assistant may list, write and delete the caller's own notes, through the controller above.
  assistantTools: NOTES_ASSISTANT_TOOLS,
  assistantHint: 'NOTES: the user\'s own private notes in this organization (notes_*); nobody else sees them.',
  // Private notes are end to end: only their author holds the key (the core's vault, docs/VAULT.md).
  vaultObjects: [{ kind: NOTE_KIND, module: 'notes', access: noteVaultAccess }],
  // Its part in the demo company: a few notes in the last weeks.
  demoCompany: notesDemoCompany,
  // The core's events it reacts to (docs/PLUGINS.md "Events"): a new member finds a welcome note.
  coreEvents: { 'member.joined': welcomeNewMember },
});
