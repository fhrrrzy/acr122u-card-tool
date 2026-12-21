import { useState } from "react";
import { Button, Card, Chip, Input, Label, TextField } from "@heroui/react";
import { api, spaced } from "./api";
import { useAction } from "./hooks";
import { ErrorBox } from "./ui";
import BlockEditor from "./BlockTab";
import FormatCard from "./FormatCard";

const Field = ({ label, value, onChange, mono = true, ...p }) => (
  <TextField value={value} onChange={onChange} {...p}><Label>{label}</Label><Input className={mono ? "hex" : ""} /></TextField>
);

function Bcc() {
  const [uid, setUid] = useState("E66D12FB"); const [out, setOut] = useState("");
  const [go, , err] = useAction(async () => setOut((await api("bcc", { uid })).bcc));
  return (
    <Card><Card.Header><Card.Title>BCC calculator</Card.Title><Card.Description>XOR of a 4-byte UID.</Card.Description></Card.Header>
      <Card.Content className="flex flex-col gap-2"><Field label="UID (8 hex)" value={uid} onChange={setUid} />
        {out && <Chip color="accent">BCC {out}</Chip>}<ErrorBox error={err} /></Card.Content>
      <Card.Footer><Button onPress={go}>Calculate</Button></Card.Footer></Card>
  );
}

function ValueBlock() {
  const [value, setValue] = useState("100"); const [addr, setAddr] = useState("0");
  const [hex, setHex] = useState(""); const [res, setRes] = useState(null);
  const [enc, , e1] = useAction(async () => { const r = await api("encode-value", { value, addr }); setHex(r.hex); setRes(null); });
  const [dec, , e2] = useAction(async () => setRes(await api("decode-value", { hex })));
  return (
    <Card><Card.Header><Card.Title>Value block</Card.Title><Card.Description>Encode a value + address, or decode 16 bytes.</Card.Description></Card.Header>
      <Card.Content className="flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-2"><Field label="Value (int32)" value={value} onChange={setValue} /><Field label="Address (0–255)" value={addr} onChange={setAddr} /></div>
        <Field label="Block (32 hex)" value={hex} onChange={(v) => setHex(v.toUpperCase())} />
        {res && (res.valid ? <Chip color="success">value {res.value}, addr {res.addr}</Chip> : <Chip color="danger">not a valid value block</Chip>)}
        <ErrorBox error={e1 || e2} /></Card.Content>
      <Card.Footer className="flex gap-2"><Button onPress={enc}>Encode</Button><Button variant="secondary" onPress={dec}>Decode</Button></Card.Footer></Card>
  );
}

function Access() {
  const [codes, setCodes] = useState(["000", "000", "000", "001"]);
  const [gpb, setGpb] = useState("69"); const [hex, setHex] = useState("FF078069"); const [res, setRes] = useState(null);
  const [enc, , e1] = useAction(async () => setHex((await api("encode-access", { codes, gpb: parseInt(gpb, 16) })).hex));
  const [dec, , e2] = useAction(async () => setRes(await api("decode-access", { hex })));
  return (
    <Card className="lg:col-span-2"><Card.Header><Card.Title>Access conditions</Card.Title>
      <Card.Description>Trailer bytes 6–9. Codes are C1C2C3 per block group (blocks 0, 1, 2, trailer).</Card.Description></Card.Header>
      <Card.Content className="flex flex-col gap-2">
        <div className="grid grid-cols-5 gap-2">
          {["Block 0", "Block 1", "Block 2", "Trailer"].map((l, i) => (
            <Field key={l} label={l} value={codes[i]} onChange={(v) => setCodes(codes.map((c, j) => (j === i ? v.replace(/[^01]/g, "").slice(0, 3) : c)))} />))}
          <Field label="GPB" value={gpb} onChange={setGpb} />
        </div>
        <Field label="Access bytes (8 hex)" value={hex} onChange={(v) => setHex(v.toUpperCase())} />
        {res && (res.valid
          ? <div className="hex text-xs flex flex-col gap-1">{res.groups.map((g) => <div key={g.group}>{g.kind === "trailer"
            ? `trailer ${g.code}: keyA write ${g.keyA_write} | AC read ${g.access_read} | AC write ${g.access_write} | keyB read ${g.keyB_read} | keyB write ${g.keyB_write}`
            : `block ${g.group} ${g.code}${g.kind === "value" ? " (value)" : ""}: read ${g.read} | write ${g.write} | inc ${g.increment} | dec ${g.decrement}`}</div>)}</div>
          : <Chip color="danger">Invalid: {res.warning}</Chip>)}
        <ErrorBox error={e1 || e2} /></Card.Content>
      <Card.Footer className="flex gap-2"><Button onPress={enc}>Encode → hex</Button><Button variant="secondary" onPress={dec}>Decode hex</Button></Card.Footer></Card>
  );
}

export default function ToolsTab({ status, cards = [] }) {
  return (
    <div className="mt-4 flex flex-col gap-4">
      <BlockEditor status={status} />
      <FormatCard status={status} cards={cards} />
      <h2 className="mt-2 text-lg font-semibold">Calculators <span className="text-sm font-normal text-muted">(no card needed)</span></h2>
      <div className="grid gap-4 lg:grid-cols-2"><Bcc /><ValueBlock /><Access /></div>
    </div>);
}
