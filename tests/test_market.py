import sys, unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from fetch_data import summarize_market, build_aggregate, deribit_classify
class MarketTests(unittest.TestCase):
    def test_aggregation(self):
        rows=[dict(symbol='A',volume_usd=100,oi_usd=20,**{'class':'equity'}),dict(symbol='B',volume_usd=300,oi_usd=40,**{'class':None})]
        s=summarize_market(rows, futures=True)
        self.assertEqual(s['equity_pct'],25)
        self.assertEqual(s['total_oi_usd'],60)
        self.assertEqual(build_aggregate({'x':{'futures':s}},'futures')['total_volume_usd'],400)
    def test_classification(self):
        self.assertEqual(deribit_classify({'underlying_type':'equity'}),'equity')
        self.assertEqual(deribit_classify({'underlying_type':'commodity'}),'commodity')
        self.assertIsNone(deribit_classify({'underlying_type':'crypto'}))
if __name__=='__main__': unittest.main()
