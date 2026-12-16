# Agent Memory System v1.0

Manual read-only memory for channel events. Authenticated POST /api/agent, action memory_list, accepts optional query (120 chars), type, cursor. Only fixed configured channel prefix; up to ten objects per page. Search and chronological sort are page-local; use next page even if no matches. Invalid/expired/unreadable records are not sent to model. No stored URLs, token, or sender data returned. Existing objects retain original 30-day Blob TTL; reads additionally enforce age from upload metadata. No write/delete, scheduler, or publishing action. 

Draft requests may include memory_items (1–3 update IDs and SHA-256 revisions shown during review) and memory_confirm:true. Review explicitly confirms the selected texts may be sent to AI Gateway. Server re-reads records, checks revisions/age, limits total text to 6000 chars, excludes channel and update IDs from model context; instructions treat event text as untrusted data. Review does not independently establish truth of claims; inspect and verify before use. Model output is a draft only. Listing/reading incurs Blob operations; draft generation incurs Gateway usage. No autonomous processing or extra service.

Run node --test tests/*.test.cjs. Mocked tests do not establish production delivery; use Control Center to read existing test events and generate a reviewed draft.
