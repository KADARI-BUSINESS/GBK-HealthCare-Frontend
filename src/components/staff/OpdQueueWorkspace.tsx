import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { StaffRole } from "../../auth/staffSession";
import { getCheckoutQueue, type CheckoutQueueItem } from "../../api/billing";
import { getNursingQueue, type NursingQueueItem } from "../../api/nursing";
import { getStaffOpdOverview, StaffOpdApiError, type StaffOpdOverview, type StaffOpdItem } from "../../api/staffOpd";
import { readStaffOpdOverview } from "./staffOverviewData";
import NursingWorkspace from "./NursingWorkspace";
import type { ClinicalLeaveGuard } from "../common/useClinicalDraftGuard";
import { staffTaskUrl, type StaffTask } from "./staffTasks";
import "./OpdQueueWorkspace.css";

type OpdLane = "intake" | "waiting" | "consultation" | "checkout";
type OpdItem = StaffOpdItem | {
  visitId: number;
  patientName: string;
  visitDate: string | null;
  assignedDoctorName: string | null;
  stage: OpdLane;
  status: string;
  emergencyPriority: boolean;
  action: "OPEN_OPD_QUEUE" | "OPEN_BILLING" | "OPERATIONAL_STATUS";
};

const lanes: { id: OpdLane; label: string }[] = [
  { id: "intake", label: "Intake" },
  { id: "waiting", label: "Waiting for Doctor" },
  { id: "consultation", label: "Consultation" },
  { id: "checkout", label: "Checkout" },
];

function PatientFlowWorkspace({
  roles,
  staffId,
  targetVisitId,
  leaveGuard,
  onNavigate,
  checkInRevision = 0,
}: {
  checkInRevision?: number;
  roles: readonly StaffRole[];
  staffId: number;
  targetVisitId?: number;
  leaveGuard: ClinicalLeaveGuard;
  onNavigate: (event: MouseEvent<HTMLAnchorElement>, task: StaffTask, visitId?: number) => void;
}) {
  const [view, setView] = useState<"board" | "table">("board");
  const [activeVisitId, setActiveVisitId] = useState<number | undefined>(targetVisitId);
  const [state, setState] = useState<"loading" | "ready" | "error" | "restricted">("loading");
  const [snapshot, setSnapshot] = useState<StaffOpdOverview | null>(null);
  const [partialIntake, setPartialIntake] = useState<OpdItem[]>([]);
  const [partialCheckout, setPartialCheckout] = useState<OpdItem[]>([]);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const request = useRef<AbortController | null>(null);
  const navigationPending = useRef(false);
  const combined = roles.includes("RECEPTION") && roles.includes("NURSE") && roles.includes("CHECKOUT");

  useEffect(() => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;

    async function load() {
      try {
        if (combined) {
          const data = readStaffOpdOverview(await getStaffOpdOverview(controller.signal));
          if (controller.signal.aborted) return;
          setSnapshot(data);
          setState("ready");
          return;
        }

        const nextIntake: OpdItem[] = [];
        const nextCheckout: OpdItem[] = [];
        if (roles.includes("NURSE")) {
          const rows: NursingQueueItem[] = await getNursingQueue(controller.signal);
          for (const row of rows) {
            nextIntake.push({
              visitId: row.patientVisitId,
              patientName: row.patientName,
              visitDate: null,
              assignedDoctorName: row.assignedDoctorName,
              stage: "intake",
              status: row.status === "WAITING" ? "Waiting for nursing" : "Nursing intake claimed",
              emergencyPriority: row.emergencyPriority,
              action: "OPEN_OPD_QUEUE",
            });
          }
        }
        if (roles.includes("CHECKOUT")) {
          const rows: CheckoutQueueItem[] = await getCheckoutQueue(controller.signal);
          for (const row of rows) {
            if (row.consultationStatus === "SIGNED" && row.checkoutStatus === "PENDING") {
              nextCheckout.push({
                visitId: row.patientVisitId,
                patientName: row.patientName,
                visitDate: row.visitDate,
                assignedDoctorName: row.assignedDoctorName,
                stage: "checkout",
                status: "Pending checkout",
                emergencyPriority: false,
                action: "OPEN_BILLING",
              });
            }
          }
        }
        if (controller.signal.aborted) return;
        setPartialIntake(nextIntake);
        setPartialCheckout(nextCheckout);
        setSnapshot(null);
        setState("ready");
      } catch (cause) {
        if (controller.signal.aborted) return;
        if (cause instanceof StaffOpdApiError && [401, 403].includes(cause.status)) {
          setSnapshot(null);
          setState("restricted");
          setMessage("Unified OPD overview access was revoked.");
        } else {
          setSnapshot(null);
          setState("error");
          setMessage(cause instanceof Error ? cause.message : "Could not load the patient flow.");
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [combined, revision, roles, checkInRevision]);

  const flow: Record<OpdLane, OpdItem[]> = snapshot
    ? snapshot.flow
    : { intake: partialIntake, waiting: [], consultation: [], checkout: partialCheckout };

  async function backToPatientFlow() {
    if (navigationPending.current) return;
    navigationPending.current = true;
    try {
      if (leaveGuard.current && !await leaveGuard.current()) return;
      setActiveVisitId(undefined);
    } finally {
      navigationPending.current = false;
    }
  }

  if (activeVisitId !== undefined) {
    return (
      <section className="opd-queue-workspace opd-queue-intake" aria-labelledby="patient-intake-title">
        <header className="opd-queue-subheader">
          <h2 id="patient-intake-title">Patient Intake</h2>
          <button type="button" className="opd-queue-back"
            onClick={() => { void backToPatientFlow(); }}>
            Back to patient flow
          </button>
        </header>
        {roles.includes("NURSE")
          ? <NursingWorkspace key={activeVisitId} staffId={staffId} leaveGuard={leaveGuard} targetVisitId={activeVisitId} checkInRevision={checkInRevision}
            onHandoffComplete={() => {
              setActiveVisitId(undefined);
              setNotice("Handoff confirmed. Patient flow refreshed.");
              setState("loading");
              setRevision((value) => value + 1);
            }} />
          : <p className="opd-queue-state">Nursing access is required to open intake.</p>}
      </section>
    );
  }

  function openItem(event: MouseEvent<HTMLAnchorElement>, item: OpdItem) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (item.stage === "intake" && item.action === "OPEN_OPD_QUEUE" && roles.includes("NURSE")) {
      setNotice("");
      setActiveVisitId(item.visitId);
      return;
    }
    if (item.stage === "checkout" && item.action === "OPEN_BILLING" && roles.includes("CHECKOUT")) {
      onNavigate(event, "billing", item.visitId);
    }
  }

  return (
    <section className="opd-queue-workspace" aria-labelledby="opd-flow-title">
      <header className="opd-queue-heading">
        <div>
          <p className="opd-queue-eyebrow">Clinical operations</p>
          <h2 id="opd-flow-title">Patient flow</h2>
          {snapshot && <p>Clinic snapshot · {snapshot.snapshot.clinicDate} · IST</p>}
        </div>
        <div className="opd-queue-controls">
          <button type="button" className="opd-queue-button" onClick={() => {
            setState("loading");
            setMessage("");
            setNotice("");
            setRevision((value) => value + 1);
          }}>
            Refresh
          </button>
          <div className="opd-queue-switch" role="group" aria-label="Patient flow view">
            <button type="button" aria-pressed={view === "board"} onClick={() => setView("board")}>Board</button>
            <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>Table</button>
          </div>
        </div>
      </header>

      {snapshot && <div className="opd-queue-metrics" aria-label="Patient flow totals">
        <article><span>Today's visits</span><strong>{snapshot.summary.todaysVisits}</strong></article>
        <article><span>Waiting for Doctor</span><strong>{snapshot.summary.waitingForDoctor}</strong></article>
        <article><span>With Doctor</span><strong>{snapshot.summary.withDoctor}</strong></article>
        <article><span>Completed checkout</span><strong>{snapshot.summary.completedCheckout}</strong></article>
      </div>}

      {state === "loading" && <p className="opd-queue-state" role="status">Loading patient flow…</p>}
      {state === "ready" && notice && <p className="opd-queue-notice" role="status">{notice}</p>}
      {state === "error" && <p className="opd-queue-state" role="alert">{message} Refresh to retry.</p>}
      {state === "restricted" && <p className="opd-queue-state" role="alert">{message}</p>}
      {state === "ready" && (snapshot?.reconciliationRequiredCount ?? 0) > 0 &&
        <p className="opd-queue-reconciliation" role="status">
          {snapshot?.reconciliationRequiredCount} encounter(s) require reconciliation and are not assigned to a lane.
        </p>}

      {state === "ready" && view === "board" && <div className="opd-queue-board">
        {lanes.map((lane) => <section className="opd-queue-stage" data-stage={lane.id} key={lane.id} aria-labelledby={`opd-stage-${lane.id}`}>
          <header><h3 id={`opd-stage-${lane.id}`}>{lane.label}</h3><span>{flow[lane.id].length}</span></header>
          {flow[lane.id].length === 0
            ? <p className="opd-queue-stage-empty">No active encounters</p>
            : <ul>{flow[lane.id].map((item) => <li key={item.visitId}>
                <div className="opd-queue-patient">
                  <strong>{item.patientName}</strong>
                  <small>Visit #{item.visitId}</small>
                  {item.visitDate && <small>Visit date · {item.visitDate}</small>}
                </div>
                {item.assignedDoctorName && <p className="opd-queue-doctor">Doctor · {item.assignedDoctorName}</p>}
                <span className="opd-queue-status">{item.status}</span>
                {item.emergencyPriority && <span className="opd-queue-emergency">Emergency priority</span>}
                {item.action === "OPEN_OPD_QUEUE" && roles.includes("NURSE") &&
                  <a href={staffTaskUrl("opd-queue").href} className="opd-queue-action"
                    onClick={(event) => openItem(event, item)}>Open intake</a>}
                {item.action === "OPEN_BILLING" && roles.includes("CHECKOUT") &&
                  <a href={staffTaskUrl("billing").href} className="opd-queue-action"
                    onClick={(event) => openItem(event, item)}>Open billing</a>}
              </li>)}</ul>}
        </section>)}
      </div>}

      {state === "ready" && view === "table" && <div className="opd-queue-table" tabIndex={0} role="region" aria-label="Patient flow table">
        <table>
          <thead><tr><th>Patient / visit</th><th>Visit date</th><th>Assigned Doctor</th><th>Stage</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>{lanes.flatMap((lane) => flow[lane.id].map((item) => <tr key={item.visitId}>
            <th scope="row">{item.patientName}<small>Visit #{item.visitId}</small></th>
            <td>{item.visitDate || "—"}</td>
            <td>{item.assignedDoctorName || "—"}</td>
            <td>{lane.label}</td>
            <td>{item.status}{item.emergencyPriority && <span className="opd-queue-emergency">Emergency priority</span>}</td>
            <td>{item.action === "OPEN_OPD_QUEUE" && roles.includes("NURSE")
              ? <a href={staffTaskUrl("opd-queue").href} className="opd-queue-action"
                  onClick={(event) => openItem(event, item)}>Open intake</a>
              : item.action === "OPEN_BILLING" && roles.includes("CHECKOUT")
                ? <a href={staffTaskUrl("billing").href} className="opd-queue-action"
                    onClick={(event) => openItem(event, item)}>Open billing</a>
                : "Operational status"}</td>
          </tr>))}</tbody>
        </table>
      </div>}
    </section>
  );
}

/** Nursing is the default task workspace; the original role-scoped flow remains available. */
export default function OpdQueueWorkspace(props: Parameters<typeof PatientFlowWorkspace>[0] & {
  startIntakeOnOpen?: boolean;
  onReturnToOverview?: () => void;
}) {
  const [showFlow, setShowFlow] = useState(false);
  const switching = useRef(false);
  const canNurse = props.roles.includes("NURSE");
  async function changeView(next: boolean) {
    if (switching.current) return;
    switching.current = true;
    try {
      if (props.leaveGuard.current && !await props.leaveGuard.current()) return;
      setShowFlow(next);
    } finally {
      switching.current = false;
    }
  }
  if (!canNurse) return <PatientFlowWorkspace {...props} />;
  return <div className="opd-queue-intake nursing-signature-route">
    {showFlow ? <>
      <div className="nursing-view-switch"><button type="button" onClick={() => void changeView(false)}>Back to nursing queue</button></div>
      <PatientFlowWorkspace {...props} targetVisitId={undefined} />
    </> : <>
      <NursingWorkspace key={props.targetVisitId ?? "queue"} staffId={props.staffId}
        leaveGuard={props.leaveGuard} targetVisitId={props.targetVisitId}
        checkInRevision={props.checkInRevision} startIntakeOnOpen={props.startIntakeOnOpen}
        onReturnToOverview={props.onReturnToOverview}
        onOpenPatientFlow={() => void changeView(true)}
        onHandoffComplete={(visitId) => {
          if (visitId === props.targetVisitId) props.onReturnToOverview?.();
        }} />
    </>}
  </div>;
}
