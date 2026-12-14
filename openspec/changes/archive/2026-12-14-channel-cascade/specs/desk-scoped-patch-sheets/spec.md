## MODIFIED Requirements

### Requirement: A row moved to another desk says where it went

Changing a row's Desk in its editor SHALL check its number on the destination desk, and SHALL ask to make
room there when it is taken. After saving, the row SHALL leave the list and one line SHALL take its
place naming where it went and its number, with one action to show that desk ("Kick is now on
Monitor · LV1 64, as 37. Show Monitor"). The next action on the panel SHALL clear the line. It SHALL
never be a toast.

#### Scenario: Moving Kick to Monitor

- **WHEN** a planner changes Kick's desk from FOH to Monitor and saves
- **THEN** Kick leaves the FOH list and the line "Kick is now on Monitor · LV1 64, as 37." appears with Show Monitor

#### Scenario: The number is taken there

- **WHEN** Kick is 1 on FOH, Monitor's 1 is taken, and the planner changes Kick's desk to Monitor and saves
- **THEN** the question names Monitor's channel on 1 and how many of Monitor's channels move
