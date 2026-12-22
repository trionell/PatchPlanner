# data-backup Specification

## Purpose
Keeps a restorable copy of every user's data away from the server, so that losing
the server or its disk does not lose their plans.
## Requirements
### Requirement: A nightly copy leaves the server

Each night the server SHALL take a consistent copy of the live database, check its
integrity, encrypt it, and store it at a different provider within the EU. A run
that the server was off for SHALL happen when it starts again.

#### Scenario: A normal night

- **WHEN** the nightly backup runs
- **THEN** a new encrypted copy is at the storage provider, and neither its name
  nor its content is readable there

#### Scenario: A damaged database

- **WHEN** the copy fails its integrity check
- **THEN** the run fails, uploads nothing and deletes no older copy

### Requirement: Only a verified upload counts

A backup SHALL be recorded as successful only after the stored copy has been
compared with the local one. A failed run SHALL leave the time of the last success
unchanged.

#### Scenario: The storage refuses the upload

- **WHEN** the upload fails
- **THEN** the run exits with an error and the last success stays the older one

### Requirement: Backups are deleted within 30 days

No copy SHALL exist more than 30 days after it was made, on the server or at the
provider. Only a run that stored a new copy SHALL delete older ones, so that
failing backups never empty the store.

#### Scenario: Retention

- **WHEN** a run succeeds and a copy made 29 days ago exists
- **THEN** that copy is deleted

#### Scenario: Backups keep failing

- **WHEN** every run fails for 40 days
- **THEN** the older copies are still there, and the backup alert has been firing

### Requirement: A backup can be restored

A restore SHALL fetch a named copy, or the newest one, decrypt it, check its
integrity and write it to a new file. It SHALL refuse to overwrite an existing
file. The steps SHALL be written down and SHALL have been carried out once from
the real store before sign-up opens.

#### Scenario: Restore the newest

- **WHEN** the operator restores without naming a copy
- **THEN** the newest copy is written to the given path and passes the check

#### Scenario: The target exists

- **WHEN** the target file already exists
- **THEN** the restore stops and the file is unchanged

