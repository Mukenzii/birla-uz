from backend.analytics import summarize,market_report

def order(day,sold,**extra):
    return {"day":day,"sku":"a","store_id":"s","title":"Book","order_id":day,"sold":sold,"ordered":sold,"cancelled":0,"returned":0,"revenue":sold*100,"commission":sold*10,"logistics":sold*5,**extra}

def test_week_uses_matching_elapsed_weekdays():
    r=summarize([order("2026-12-01",4),order("2026-11-24",2),order("2026-11-29",20)],[],[],{},"2026-11-30","2026-12-01","weekly")
    assert r["period"]["previous_start"]=="2026-11-23"
    assert r["period"]["previous_end"]=="2026-11-24"
    assert r["changes"]["sold"]==100

def test_month_clamps_previous_month_length():
    r=summarize([],[],[],{},"2026-03-01","2026-03-31","monthly")
    assert r["period"]["previous_start"]=="2026-02-01"
    assert r["period"]["previous_end"]=="2026-02-28"

def test_costs_expenses_and_unknown_fees():
    rows=[order("2026-12-01",2)]
    r=summarize(rows,[{"day":"2026-12-01","amount":10}],[],{"a":40},"2026-12-01","2026-12-01")
    assert r["metrics"]["contribution"]==80
    rows[0]["financial_complete"]=False
    r=summarize(rows,[],[],{"a":40},"2026-12-01","2026-12-01")
    assert r["metrics"]["contribution"] is None
    assert r["metrics"]["payout"] is None
    assert r["metrics"]["commission"] is None

def test_stock_missing_is_not_zero_and_skus_stay_separate():
    p=[{"sku":"a","title":"Same","store_id":"s","stock":None},{"sku":"b","title":"Same","store_id":"s","stock":0}]
    r=summarize([],[],p,{},"2026-12-01","2026-12-01")
    assert len(r["products"])==2
    assert r["metrics"]["stock_unknown"]==1
    assert len(r["tasks"])==1
    assert r["changes"]["sold"] is None

def test_rolling_market_counter_not_summed():
    rows=[{"product_id":"p","title":"Book","store_name":"Shop","price":100,"weekly_buyers":10,"observed_at":"2026-12-01T12:00:00+05:00"},
          {"product_id":"p","title":"Book","store_name":"Shop","price":120,"weekly_buyers":12,"observed_at":"2026-12-02T12:00:00+05:00"}]
    r=market_report(rows,"2026-12-01","2026-12-02")
    assert r["shops"][0]["estimate"]==1440
    assert len(r["products"])==1 and r["products"][0]["observations"]==2
    assert r["daily_available"] is False
