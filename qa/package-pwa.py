"""Package exact verified static outputs for release review, not deployment."""
import hashlib, pathlib, sys, zipfile, json
base=pathlib.Path(sys.argv[1]).resolve()
out=base/'artifacts';out.mkdir()
assert base.is_dir()
receipts={}
for app in ('guides','dashboard'):
    root=base/app;dest=out/f'importclose-{app}-pwa.zip'
    files=sorted(p for p in root.rglob('*') if p.is_file())
    assert any(p.relative_to(root).as_posix()=='index.html' for p in files)
    assert any(p.relative_to(root).as_posix()=='manifest.webmanifest' for p in files)
    for p in files:
        assert not p.is_symlink() and not any(x.startswith('.') for x in p.relative_to(root).parts)
        assert p.suffix not in ('.csv','.sqlite','.db','.env','.pem','.key','.log','.zip','.py','.ts')
    if app=='guides':
        assert len(list(root.rglob('index.html')))==23
        assert all('/api/' not in p.read_text() for p in root.rglob('*.html'))
    else:
        html=(root/'index.html').read_text()
        assert 'Hosted synthetic rehearsal' in html and 'Fictional data only.' in html
        assert 'data-hosted-replay="true"' in html and 'no live connections or authentication' in html
        assert 'name="robots" content="noindex,nofollow,noarchive"' in html
        assert 'Set-Cookie:' not in html and '.env' not in html
    with zipfile.ZipFile(dest,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for p in files:
            info=zipfile.ZipInfo(p.relative_to(root).as_posix(),date_time=(2026,12,25,0,0,0))
            info.compress_type=zipfile.ZIP_DEFLATED;info.external_attr=0o100644<<16
            z.writestr(info,p.read_bytes(),compresslevel=9)
    digest=hashlib.sha256(dest.read_bytes()).hexdigest()
    receipts[dest.name]={'sha256':digest,'files':len(files),'bytes':dest.stat().st_size,'scope':'educational public content' if app=='guides' else 'fictional synthetic replay'}
    print(digest,dest.name)
(out/'SHA256SUMS').write_text(''.join(f"{v['sha256']}  {k}\n" for k,v in receipts.items()))
(out/'receipt.json').write_text(json.dumps(receipts,indent=2)+'\n')
