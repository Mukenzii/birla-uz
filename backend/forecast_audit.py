"""Read-only real-data validation: python -m backend.forecast_audit --tenant ID --output data/report.json."""
import argparse
import json
import sqlite3
from datetime import date, timedelta
from pathlib import Path
from .analytics import today, stamp
from .db import DB
from . import store_forecast as model


def snapshot(tenant, as_of=None):
    as_of=as_of or today()
    last=as_of-timedelta(days=1)
    with sqlite3.connect(f'file:{DB}?mode=ro',uri=True) as c:
        if not c.execute('SELECT 1 FROM tenants WHERE id=?',(tenant,)).fetchone():
            raise ValueError('Workspace not found')
        names=dict(c.execute('SELECT id,name FROM stores WHERE tenant_id=?',(tenant,)))
        successes=[r[0] for r in c.execute('SELECT c.last_success FROM stores s JOIN connections c ON c.id=s.connection_id AND c.tenant_id=s.tenant_id WHERE s.tenant_id=?',(tenant,))]
        if successes:
            if any(not s for s in successes):raise ValueError('A store has not completed a sync')
            last=min(last,min(date.fromisoformat(s[:10])-timedelta(days=1) for s in successes))
        rows=c.execute("SELECT store_id,day,payload FROM records WHERE tenant_id=? AND kind='order' AND day>=? AND day<=?",(tenant,(as_of-timedelta(days=112)).isoformat(),last.isoformat())).fetchall()
    first=min((date.fromisoformat(r[1]) for r in rows),default=last+timedelta(days=1))
    n=max(0,(last-first).days+1)
    amounts={s:[None]*n for s in names};units={s:[None]*n for s in names}
    earliest={}
    for sid,day,_ in rows:earliest[sid]=min(earliest.get(sid,day),day)
    for sid,day in earliest.items():
        offset=(date.fromisoformat(day)-first).days
        amounts[sid]=[None]*offset+[0]*(n-offset);units[sid]=[None]*offset+[0]*(n-offset)
    for sid,day,payload in rows:
        p=json.loads(payload);count=max(0,int(p.get('ordered') or 0)-int(p.get('cancelled') or 0))
        i=(date.fromisoformat(day)-first).days
        units[sid][i]+=count;amounts[sid][i]+=count*int(p.get('price') or 0)
    return amounts,units,names,last+timedelta(days=1)


def audit(tenant):
    amounts,units,names,first=snapshot(tenant)
    scores,_=model.evaluate(amounts,units,first)
    recent,_=model.evaluate(amounts,units,first,days=14)
    stores=[]
    for sid in amounts:
        stats,_=model.evaluate(amounts,units,first,sid)
        stores.append({'name':names.get(sid,sid),'history_days':len(model.observed(units[sid])),
                       'method':'quantity_price' if len(model.observed(units[sid]))>=model.MATURE_DAYS else 'short_history',
                       'periods':stats})
    checks={}
    for label,score in [('28_days',scores['1']),('14_days',recent['1'])]:
        checks[label]=score['days']>=14 and all(score[k] is not None and score['baseline_'+k] is not None and score[k]<score['baseline_'+k] for k in ['wape','units_wape'])
    for period in ['7','30']:
        score=scores[period]
        checks[period+'_day_totals']=score['days']>=7 and all(score[k] is not None and score['baseline_'+k] is not None and score[k]<=score['baseline_'+k]+.1 for k in ['wape','units_wape'])
    return {'generated_at':stamp(),'model':model.MODEL_VERSION,'baseline':'Birla 0.2.1',
            'through':(first-timedelta(days=1)).isoformat(),'portfolio':scores,'recent14':recent['1'],
            'stores':stores,'release_checks':checks,'passed':all(checks.values()),
            'limits':['Retrospective rolling forecasts use current synced records, including late cancellations.',
                      'Each prediction uses only dates before its origin; this is not an untouched external test set.',
                      'Seven- and thirty-day windows overlap; counts are windows, not independent months.',
                      'Error is WAPE on net order values and units, not profit or settled buyouts.',
                      'Stores without enough recorded history remain on a provisional fallback.']}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tenant',required=True)
    parser.add_argument('--output',type=Path,required=True)
    args=parser.parse_args()
    report=audit(args.tenant)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    args.output.chmod(0o600)
    print(json.dumps({'passed':report['passed'],'portfolio':report['portfolio'],'recent14':report['recent14'],'output':str(args.output)},ensure_ascii=False))
    return 0 if report['passed'] else 1

if __name__=='__main__':
    raise SystemExit(main())
