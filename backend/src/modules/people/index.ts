// The people module's public API (milestone 13). Other modules import only from here.
export { PeopleModule } from './people.module';
export { PeopleWorkerModule } from './people-jobs';
export { PeopleDevModule } from './lifecycle.controller';
export { PeopleAccess } from './people-access';
export { CallerAccess, FUNCTIONAL_ROLES, type FunctionalRole } from './caller-access';
export { ABSENCE_SOURCE, absenceRegistry, type AbsenceSource, type Approver, type ApproverResult, resolveApprovers, SELF_APPROVED_LABEL } from './approvers';
export { createInvitedEmployee, dropUnusedInvitedEmployees, linkNewMember, type NewMember, syncMemberNames, syncWorkEmail, unlinkMember } from './linking';
export { assertLowestUnit, type InvitedPlacement, placeInvitedEmployee } from './invited-unit';
export { assertValidManager, lockReportingLines, loopMessage, type ManagerChange, queueManagerEmails, setManagers } from './reporting-lines';
export { UNIT_USAGE, type UnitUsage } from './unit-usage';
export { applyCeoRule } from './org.service';
export { domesticFromIban, formatIban, maskIban, parseBankAccount, type ParsedAccount, shortMaskIban } from './iban';
export { cleanName, normalizeForSearch } from './search';
// The people the app shows (CD-226): Approvals and Today's status list the same (CD-336).
export { shownEmployee } from './employees.service';
export { allows, PERMISSION_MODULES, type PermissionRelation, type PermissionScope, permissionRow, relationsFor } from './permissions';
// The staging seed (src/seed-staging.ts, CD-313).
export { EmployeesService } from './employees.service';
export { OrgService } from './org.service';
