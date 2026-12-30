import { useState, useEffect } from 'react';
import { Alert, Button, Divider, Flex, Icon, Image, Tooltip, Input, Link, LoadingSpinner, Select, Tab, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, Text, TextArea, hubspot } from '@hubspot/ui-extensions';

// Your deployed backend. Must match the URLs in ../app-hsmeta.json.
const BACKEND_ORIGIN = "https://your-backend.example.com";
const BACKEND = `${BACKEND_ORIGIN}/api/settings`;
const UPLOADER = `${BACKEND_ORIGIN}/upload.html`;

hubspot.extend<'settings'>(({ actions }) => <SettingsPage actions={actions} />);

/** " · Jul 26, 2026, 5:14 PM" — a bare count gives a dealer no way to tell a fresh sync
 *  from a stale one, which is the first thing they check when the site looks wrong. */
function when(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : ` · ${d.toLocaleString()}`;
}

function SettingsPage({ actions }: { actions: any }) {
  const [feedUrl, setFeedUrl] = useState('');
  const [feedFormat, setFeedFormat] = useState('csv');
  const [status, setStatus] = useState<{ variant: 'success' | 'danger' | 'info'; message: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cmsPageId, setCmsPageId] = useState('');
  const [pagePublished, setPagePublished] = useState(false);
  const [pageUrl, setPageUrl] = useState('');
  const [publishSaving, setPublishSaving] = useState(false);
  const [publishStatus, setPublishStatus] = useState<{ variant: 'success' | 'danger'; message: string } | null>(null);
  const [coverage, setCoverage] = useState<any>(null);
  const [hasAuth, setHasAuth] = useState(false);
  const [authUser, setAuthUser] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [authTouched, setAuthTouched] = useState(false);
  const [v, setV] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const [addStatus, setAddStatus] = useState<{ variant: 'success' | 'danger' | 'warning'; message: string } | null>(null);
  const [list, setList] = useState<any[]>([]);
  const [listTotal, setListTotal] = useState(0);
  const [listQuery, setListQuery] = useState('');
  const [listOffset, setListOffset] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [edit, setEdit] = useState<any>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editStatus, setEditStatus] = useState<{ variant: 'success' | 'danger' | 'warning'; message: string } | null>(null);

  useEffect(() => {
    hubspot.fetch(BACKEND, { method: 'GET' })
      .then((r) => {
        // 404 is the legitimate "nothing configured yet" state, not an error.
        if (r.status === 404) return null;
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((s: any) => {
        if (s) {
          setFeedUrl(s.feedUrl ?? '');
          setFeedFormat(s.feedFormat ?? 'csv');
          setCmsPageId(s.cmsPageId ?? '');
          setPagePublished(s.pagePublished ?? false);
          setHasAuth(Boolean(s.hasFeedAuth));
          setAuthUser(s.feedAuthUsername ?? '');
          if (s.lastSync?.counts) {
            setStatus({ variant: 'info', message: `Last sync: ${s.lastSync.counts.total ?? 0} vehicles${when(s.lastSync.finishedAt)}` });
          }
        }
      })
      .catch((e: any) => setStatus({ variant: 'danger', message: `Could not load your current settings (${e?.message ?? 'unknown'}). Check your connection and refresh.` }))
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    setSaving(true); setStatus(null);
    try {
      // Omitted entirely unless touched, so saving other settings never disturbs a stored
      // credential; null is the explicit "remove it" signal.
      const body: any = { feedUrl, feedFormat };
      if (authTouched) body.feedAuth = authUser ? { username: authUser, password: authPass } : null;
      const res = await hubspot.fetch(BACKEND, { method: 'POST', body });
      const data: any = await res.json().catch(() => ({}));
      if (res.status === 200 && !data?.result?.error) {
        const n = data?.result?.counts?.total ?? data?.lastSync?.counts?.total ?? 0;
        setCoverage(data?.coverage ?? null);
        setAuthTouched(false);
        setAuthPass('');
        setHasAuth(Boolean(authUser));
        setStatus({ variant: 'success', message: `Synced ${n} vehicles ✓${when(data?.lastSync?.finishedAt)}` });
      } else if (res.status === 422) {
        setCoverage(null);
        setStatus({ variant: 'danger', message: data.error ?? 'That feed could not be read.' });
      } else {
        setStatus({ variant: 'danger', message: data?.result?.error ?? `Something went wrong (HTTP ${res.status}). Please try again.` });
      }
    } catch {
      setStatus({ variant: 'danger', message: 'Could not reach the sync service.' });
    } finally { setSaving(false); }
  };

  const setField = (k: string) => (val: any) => setV((prev) => ({ ...prev, [k]: String(val ?? '') }));

  // The uploader is a hosted page, so it cannot talk back into this extension directly.
  // It parks the URLs against the ticket; we collect them when the modal closes.
  const openUploader = async (target: 'add' | 'edit' = 'add') => {
    setAddStatus(null);
    try {
      const res = await hubspot.fetch(BACKEND, { method: 'POST', body: { action: 'uploadTicket' } });
      const { ticket } = (await res.json()) as any;
      if (!ticket) throw new Error('no ticket');
      actions.openIframeModal(
        { uri: `${UPLOADER}?t=${encodeURIComponent(ticket)}`, height: 640, width: 720, title: 'Add photos' },
        async () => {
          try {
            const r = await hubspot.fetch(BACKEND, { method: 'POST', body: { action: 'uploadResults', ticket } });
            const { urls } = (await r.json()) as any;
            if (urls?.length) {
              if (target === 'edit') {
                setEdit((prev: any) => (prev ? { ...prev, photos: [...(prev.photos ?? []), ...urls] } : prev));
                setEditStatus({ variant: 'success', message: `${urls.length} photo(s) added. Save to apply.` });
              } else {
                setV((prev) => ({ ...prev, photos: [prev.photos, ...urls].filter(Boolean).join('\n') }));
                setAddStatus({ variant: 'success', message: `${urls.length} photo(s) added to this vehicle.` });
              }
            }
          } catch {
            setAddStatus({ variant: 'danger', message: 'Photos uploaded, but we could not attach them. Reopen the uploader to try again.' });
          }
        },
      );
    } catch {
      setAddStatus({ variant: 'danger', message: 'Could not open the photo uploader. Please try again.' });
    }
  };

  const addVehicle = async () => {
    setAdding(true); setAddStatus(null);
    try {
      const res = await hubspot.fetch(BACKEND, { method: 'POST', body: { action: 'addVehicle', vehicle: v } });
      const data: any = await res.json().catch(() => ({}));
      if (res.status === 200) {
        setV({});
        setAddStatus(data.protected === false
          ? { variant: 'warning', message: `Added ${data.vin}, but your inventory table has no "source" column — the next feed sync will mark it sold. Add a text column named "source" in Content → HubDB → inventory.` }
          : { variant: 'success', message: `Added ${data.vin}. It's live on your inventory page and searchable now.` });
      } else if (res.status === 422) {
        setAddStatus({ variant: 'danger', message: data.error ?? 'That vehicle could not be added.' });
      } else {
        setAddStatus({ variant: 'danger', message: `Something went wrong (HTTP ${res.status}). Please try again.` });
      }
    } catch {
      setAddStatus({ variant: 'danger', message: 'Could not reach the service. Please try again.' });
    } finally { setAdding(false); }
  };

  // Short enough that the editor stays on screen when a row is opened.
  const PAGE = 10;

  const loadVehicles = async (offset = 0, query = listQuery) => {
    setListLoading(true);
    try {
      const res = await hubspot.fetch(BACKEND, { method: 'POST', body: { action: 'listVehicles', query, offset, limit: PAGE } });
      const data: any = await res.json().catch(() => ({}));
      setList(data.rows ?? []);
      setListTotal(data.total ?? 0);
      setListOffset(offset);
    } catch {
      setEditStatus({ variant: 'danger', message: 'Could not load your inventory. Please try again.' });
    } finally { setListLoading(false); }
  };

  const saveEdit = async () => {
    if (!edit) return;
    setEditSaving(true); setEditStatus(null);
    try {
      const { id, manual, vin, ...patch } = edit;
      const res = await hubspot.fetch(BACKEND, { method: 'POST', body: { action: 'updateVehicle', rowId: id, patch } });
      const data: any = await res.json().catch(() => ({}));
      if (res.status === 200) {
        setEdit(null);
        await loadVehicles(listOffset);
        setEditStatus(data.tookOwnership
          ? { variant: 'warning', message: `Saved. ${data.vin} is now managed by hand, so your feed will no longer update it.` }
          : { variant: 'success', message: `Saved ${data.vin}.` });
      } else if (res.status === 422) {
        setEditStatus({ variant: 'danger', message: data.error ?? 'That change could not be saved.' });
      } else {
        setEditStatus({ variant: 'danger', message: `Something went wrong (HTTP ${res.status}).` });
      }
    } catch {
      setEditStatus({ variant: 'danger', message: 'Could not reach the service. Please try again.' });
    } finally { setEditSaving(false); }
  };

  const editField = (k: string) => (val: any) => setEdit((p: any) => ({ ...p, [k]: val }));

  // Two steps on purpose: this removes the row, its public page and its search record, and
  // there is no undo. The second press is the confirmation.
  const removeVehicle = async () => {
    if (!edit) return;
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setEditSaving(true); setEditStatus(null);
    try {
      const res = await hubspot.fetch(BACKEND, { method: 'POST', body: { action: 'deleteVehicle', rowId: edit.id } });
      const data: any = await res.json().catch(() => ({}));
      if (res.status === 200) {
        setEdit(null); setConfirmDelete(false);
        await loadVehicles(listOffset);
        setEditStatus(data.willReturnFromFeed
          ? { variant: 'warning', message: `Deleted ${data.vin}. It is still in your feed, so the next sync will add it back — remove it from the feed, or mark it Sold instead.` }
          : { variant: 'success', message: `Deleted ${data.vin}.` });
      } else if (res.status === 422) {
        setEditStatus({ variant: 'danger', message: data.error ?? 'That vehicle could not be deleted.' });
      } else {
        setEditStatus({ variant: 'danger', message: `Something went wrong (HTTP ${res.status}).` });
      }
    } catch {
      setEditStatus({ variant: 'danger', message: 'Could not reach the service. Please try again.' });
    } finally { setEditSaving(false); }
  };

  const publish = async () => {
    setPublishSaving(true); setPublishStatus(null);
    try {
      const res = await hubspot.fetch(BACKEND, { method: 'POST', body: { action: 'publish' } });
      const data: any = await res.json().catch(() => ({}));
      if (res.status === 200 && data?.url) {
        setPageUrl(data.url);
        setPagePublished(true);
        setPublishStatus({ variant: 'success', message: 'Your inventory page is now live.' });
      } else {
        setPublishStatus({ variant: 'danger', message: data?.error ?? 'Could not publish. Please try again.' });
      }
    } catch {
      setPublishStatus({ variant: 'danger', message: 'Could not reach the service. Please try again.' });
    } finally { setPublishSaving(false); }
  };

  if (loading) return <LoadingSpinner label="Loading settings…" />;

  return (
    <Tabs defaultSelected="vehicles">
      <Tab tabId="vehicles" title="Vehicles">
      <Flex direction="column" gap="sm">
        <Text format={{ fontWeight: 'bold' }}>Your inventory</Text>
        <Input name="vsearch" label="Search" value={listQuery} onInput={(v: any) => setListQuery(String(v ?? ''))}
          placeholder="VIN, stock #, make or model — leave blank to list everything" />
        <Flex direction="row" gap="sm" justify="start">
          <Button variant="primary" onClick={() => loadVehicles(0)} disabled={listLoading}>
            {listLoading ? 'Loading…' : 'Search'}
          </Button>
          {listQuery && <Button onClick={() => { setListQuery(''); loadVehicles(0, ''); }}>Clear</Button>}
        </Flex>
        {list.length === 0 && !listLoading && (
          <Text>No vehicles loaded yet. Press Search to list your inventory.</Text>
        )}

        {edit && (
          <Flex direction="column" gap="sm">
            <Divider />
            <Text format={{ fontWeight: 'bold' }}>{edit.year} {edit.make} {edit.model}</Text>
            <Text>VIN {edit.vin || '—'}</Text>
            {/* A banner for something that is merely true of most rows reads as an error and
                gets skimmed. The state belongs inline; the consequence belongs behind the ⓘ. */}
            <Flex direction="row" gap="xs" align="center">
              <Text>Source: {edit.manual ? 'Manual' : 'Feed'}</Text>
              <Tooltip placement="right">
                <Icon name="info" />
                {edit.manual
                  ? 'This vehicle is managed by hand. Your feed never changes or removes it.'
                  : "This vehicle comes from your feed. Saving a change switches it to Manual so the next sync can't undo your edit — it will then stop updating from your feed."}
              </Tooltip>
            </Flex>
            <Input name="e_stock" label="Stock #" value={edit.stockNumber ?? ''} onInput={editField('stockNumber')} />
            <Input name="e_year" label="Year" value={String(edit.year ?? '')} onInput={editField('year')} />
            <Input name="e_make" label="Make" value={edit.make ?? ''} onInput={editField('make')} />
            <Input name="e_model" label="Model" value={edit.model ?? ''} onInput={editField('model')} />
            <Input name="e_trim" label="Trim" value={edit.trim ?? ''} onInput={editField('trim')} />
            <Input name="e_msrp" label="MSRP" value={String(edit.msrp ?? '')} onInput={editField('msrp')} />
            <Input name="e_price" label="Price" value={String(edit.price ?? '')} onInput={editField('price')} />
            <Input name="e_rebate" label="Rebate price" value={String(edit.rebatePrice ?? '')} onInput={editField('rebatePrice')} />
            <Input name="e_miles" label="Mileage" value={String(edit.miles ?? '')} onInput={editField('miles')} />
            <Select name="e_condition" label="Condition" value={edit.condition || 'new'} onChange={editField('condition')}
              options={[{ label: 'New', value: 'new' }, { label: 'Used', value: 'used' }]} />
            <Input name="e_body" label="Body type" value={edit.bodyType ?? ''} onInput={editField('bodyType')} />
            <Input name="e_color" label="Exterior color" value={edit.extColor ?? ''} onInput={editField('extColor')} />
            <Input name="e_fuel" label="Fuel type" value={edit.fuelType ?? ''} onInput={editField('fuelType')} />
            {/* Thumbnails rather than a textarea of URLs: a dealer recognises the truck, not
                the link, and the first photo is the one buyers see everywhere. */}
            <Text format={{ fontWeight: 'bold' }}>Photos ({(edit.photos ?? []).length})</Text>
            {(edit.photos ?? []).length === 0 && <Text>No photos on this vehicle yet.</Text>}
            {(edit.photos ?? []).map((url: string, i: number) => (
              <Flex key={url + i} direction="row" gap="sm" align="center">
                <Image src={url} alt={`Photo ${i + 1}`} width={72} />
                <Text>{i === 0 ? 'Main photo' : `Photo ${i + 1}`}</Text>
                {i !== 0 && (
                  <Button onClick={() => editField('photos')([url, ...(edit.photos ?? []).filter((p: string) => p !== url)])}>
                    Make main
                  </Button>
                )}
                <Button variant="destructive"
                  onClick={() => editField('photos')((edit.photos ?? []).filter((_: string, j: number) => j !== i))}>
                  Remove
                </Button>
              </Flex>
            ))}
            <Button onClick={() => openUploader('edit')}>Upload photos…</Button>
            <TextArea name="e_desc" label="Description" rows={3} value={edit.description ?? ''} onChange={editField('description')} />
            <Select name="e_status" label="Listing status" value={edit.status || 'available'} onChange={editField('status')}
              options={[{ label: 'Available', value: 'available' }, { label: 'Sold (remove from the site)', value: 'sold' }]} />
            {editStatus && (
              <Alert title={editStatus.variant === 'danger' ? 'Error' : 'Saved'} variant={editStatus.variant}>{editStatus.message}</Alert>
            )}
            <Flex direction="row" gap="sm">
              <Button variant="primary" onClick={saveEdit} disabled={editSaving}>{editSaving ? 'Saving…' : 'Save changes'}</Button>
              <Button onClick={() => { setEdit(null); setEditStatus(null); setConfirmDelete(false); }}>Cancel</Button>
              <Button variant="destructive" onClick={removeVehicle} disabled={editSaving}>
                {confirmDelete ? 'Confirm delete' : 'Delete vehicle'}
              </Button>
            </Flex>
            {confirmDelete && (
              <Text>
                This removes the vehicle, its page and its search listing. There is no undo.
                {!edit.manual && ' It is in your feed, so the next sync will add it back.'}
              </Text>
            )}
          </Flex>
        )}

        {list.length > 0 && (
          <>
            <Table bordered={true}>
              <TableHead>
                <TableRow>
                  <TableHeader>Photo</TableHeader>
                  <TableHeader>Stock #</TableHeader>
                  <TableHeader>Year</TableHeader>
                  <TableHeader>Make</TableHeader>
                  <TableHeader>Model</TableHeader>
                  <TableHeader>Trim</TableHeader>
                  <TableHeader>MSRP</TableHeader>
                  <TableHeader>Price</TableHeader>
                  <TableHeader>Rebate</TableHeader>
                  <TableHeader>Photos</TableHeader>
                  <TableHeader>Source</TableHeader>
                  <TableHeader> </TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {list.map((r: any) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      {r.photos?.[0]
                        ? <Image src={r.photos[0]} alt={`${r.year} ${r.make} ${r.model}`} width={56} />
                        : <Text>—</Text>}
                    </TableCell>
                    <TableCell>{r.stockNumber || '—'}</TableCell>
                    <TableCell>{r.year ?? '—'}</TableCell>
                    <TableCell>{r.make}</TableCell>
                    <TableCell>{r.model}</TableCell>
                    <TableCell>{r.trim || '—'}</TableCell>
                    <TableCell>{r.msrp ? `$${Number(r.msrp).toLocaleString()}` : '—'}</TableCell>
                    <TableCell>{r.price ? `$${Number(r.price).toLocaleString()}` : 'Call for Price'}</TableCell>
                    <TableCell>{r.rebatePrice ? `$${Number(r.rebatePrice).toLocaleString()}` : '—'}</TableCell>
                    <TableCell>{r.photos?.length ?? 0}</TableCell>
                    <TableCell>{r.manual ? 'Manual' : 'Feed'}</TableCell>
                    <TableCell>
                      <Button variant={edit?.id === r.id ? 'primary' : 'secondary'}
                        onClick={() => { setEdit({ ...r }); setEditStatus(null); setConfirmDelete(false); }}>
                        {edit?.id === r.id ? 'Editing' : 'Edit'}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Flex direction="row" gap="sm">
              <Button disabled={listOffset === 0} onClick={() => loadVehicles(Math.max(0, listOffset - PAGE))}>Previous</Button>
              <Text>{listOffset + 1}–{Math.min(listOffset + PAGE, listTotal)} of {listTotal}</Text>
              <Button disabled={listOffset + PAGE >= listTotal} onClick={() => loadVehicles(listOffset + PAGE)}>Next</Button>
            </Flex>
          </>
        )}
        {editStatus && !edit && (
          <Alert title={editStatus.variant === 'success' ? 'Saved' : editStatus.variant === 'warning' ? 'Saved' : 'Error'} variant={editStatus.variant}>
            {editStatus.message}
          </Alert>
        )}

      </Flex>
      </Tab>

      <Tab tabId="manual" title="Add a vehicle">
      <Flex direction="column" gap="sm">
        <Text format={{ fontWeight: 'bold' }}>Add a vehicle manually</Text>
        <Text>For units that aren't in your feed. These are never changed or removed by a feed sync.</Text>
        <Input name="vin" label="VIN" required value={v.vin ?? ''} onInput={setField('vin')} />
        <Input name="year" label="Year" required value={v.year ?? ''} onInput={setField('year')} placeholder="2026" />
        <Input name="make" label="Make" required value={v.make ?? ''} onInput={setField('make')} />
        <Input name="model" label="Model" required value={v.model ?? ''} onInput={setField('model')} />
        <Input name="stockNumber" label="Stock #" value={v.stockNumber ?? ''} onInput={setField('stockNumber')} />
        <Input name="trim" label="Trim" value={v.trim ?? ''} onInput={setField('trim')} />
        <Input name="msrp" label="MSRP" value={v.msrp ?? ''} onInput={setField('msrp')} placeholder="210000" />
        <Input name="price" label="Price" value={v.price ?? ''} onInput={setField('price')} placeholder="189000" />
        <Input name="rebatePrice" label="Rebate price" value={v.rebatePrice ?? ''} onInput={setField('rebatePrice')} />
        <Input name="miles" label="Mileage" value={v.miles ?? ''} onInput={setField('miles')} placeholder="4088" />
        <Select name="condition" label="Condition" value={v.condition ?? 'new'} onChange={setField('condition')}
          options={[{ label: 'New', value: 'new' }, { label: 'Used', value: 'used' }]} />
        <Input name="bodyType" label="Body type" value={v.bodyType ?? ''} onInput={setField('bodyType')} placeholder="Dump" />
        <Input name="extColor" label="Exterior color" value={v.extColor ?? ''} onInput={setField('extColor')} />
        <Input name="fuelType" label="Fuel type" value={v.fuelType ?? ''} onInput={setField('fuelType')} placeholder="Diesel" />
        <Button onClick={() => openUploader('add')}>Upload photos…</Button>
        {v.photos
          ? <Text>{v.photos.split('\n').filter(Boolean).length} photo(s) attached.</Text>
          : <Text>No photos yet.</Text>}
        <Input name="description" label="Description" value={v.description ?? ''} onInput={setField('description')} />
        <Button variant="primary" onClick={addVehicle} disabled={adding || !v.vin || !v.year || !v.make || !v.model}>
          {adding ? 'Adding…' : 'Add vehicle'}
        </Button>
        {addStatus && (
          <Alert title={addStatus.variant === 'success' ? 'Added' : addStatus.variant === 'warning' ? 'Added, with a warning' : 'Error'} variant={addStatus.variant}>
            {addStatus.message}
          </Alert>
        )}
      </Flex>
      </Tab>

      <Tab tabId="feed" title="Inventory feed">
    <Flex direction="column" gap="md">
      <Text>Point the app at your inventory feed. We validate it and sync immediately.</Text>
      <Input name="feedUrl" label="Feed URL" value={feedUrl} onInput={setFeedUrl} placeholder={`https://yoursite.com/inventory.${feedFormat}`} />
      <Text>Your public inventory feed (CSV, XML, or JSON). This is the URL your website or DMS exports vehicles to — ask your web provider if you're unsure.</Text>
      <Select name="feedFormat" label="Format" value={feedFormat} onChange={(v) => setFeedFormat(String(v))}
        options={[{ label: 'CSV', value: 'csv' }, { label: 'XML', value: 'xml' }, { label: 'JSON', value: 'json' }]} />
      <Text>
        Don't have a feed yet? <Link href={`${BACKEND_ORIGIN}/inventory-template.csv`}>Download our CSV template</Link> to
        see exactly which columns we look for — fill it in, host it at a public link, and paste that link above.
      </Text>
      <Text format={{ fontWeight: 'bold' }}>Feed sign-in (optional)</Text>
      <Text>Only if your feed is password protected. Leave blank for a public feed.</Text>
      <Input name="feedUser" label="Username" value={authUser}
        onInput={(v: any) => { setAuthUser(String(v ?? '')); setAuthTouched(true); }} />
      <Input name="feedPass" label="Password" type="password"
        value={authPass} placeholder={hasAuth ? '••••••••  (saved)' : ''}
        onInput={(v: any) => { setAuthPass(String(v ?? '')); setAuthTouched(true); }} />
      {hasAuth && <Text>A password is saved. Leave this blank to keep it, or clear the username to remove it.</Text>}

      <Button variant="primary" onClick={save} disabled={saving || !feedUrl}>{saving ? 'Saving…' : 'Save & sync now'}</Button>
      {status && <Alert title={status.variant === 'success' ? 'Success' : status.variant === 'danger' ? 'Error' : 'Status'} variant={status.variant}>{status.message}</Alert>}

      {coverage && (
        <Flex direction="column" gap="sm">
          <Text format={{ fontWeight: 'bold' }}>What we found in your feed</Text>
          <Text>Matched: {coverage.matched.join(', ')}</Text>
          {coverage.unmatched?.length > 0 && (
            <Alert title="Some details are missing" variant="warning">
              We couldn't find {coverage.unmatched.join(', ')} in your feed. Those vehicles will
              publish without that information, and buyers won't be able to filter on it. Ask your
              feed provider to include those columns.
            </Alert>
          )}
          {coverage.guessed?.length > 0 && <Text>We had to guess: {coverage.guessed.join(', ')}. Check a few listings look right.</Text>}
          <Text>{coverage.withPrice} vehicles have a price · {coverage.withPhotos} have photos</Text>
        </Flex>
      )}

      {pagePublished && (
        <Flex direction="column" gap="md">
          <Text>Your inventory page is live.</Text>
          {pageUrl && <Link href={pageUrl}>{pageUrl}</Link>}
        </Flex>
      )}
      {!pagePublished && cmsPageId && (
        <Flex direction="column" gap="md">
          <Text>Your inventory page is ready to go live.</Text>
          <Button variant="primary" onClick={publish} disabled={publishSaving}>{publishSaving ? 'Publishing…' : 'Publish inventory page'}</Button>
          {publishStatus && <Alert title={publishStatus.variant === 'success' ? 'Success' : 'Error'} variant={publishStatus.variant}>{publishStatus.message}</Alert>}
        </Flex>
      )}
    </Flex>
      </Tab>

    </Tabs>
  );
}
