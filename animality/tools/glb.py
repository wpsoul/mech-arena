import json,struct,numpy as np
T={5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32}; K={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
class G:
    def __init__(s,f):
        b=open(f,'rb').read(); n=struct.unpack('<I',b[12:16])[0]; s.j=json.loads(b[20:20+n]); s.b=b[28+n:]; s.par={c:i for i,x in enumerate(s.j['nodes']) for c in x.get('children',[])}
    def acc(s,i):
        a=s.j['accessors'][i]; v=s.j['bufferViews'][a['bufferView']]; t=T[a['componentType']]; k=K[a['type']]; o=v.get('byteOffset',0)+a.get('byteOffset',0); st=v.get('byteStride',0) or np.dtype(t).itemsize*k; r=np.lib.stride_tricks.as_strided(np.frombuffer(s.b,np.uint8,st*(a['count']-1)+np.dtype(t).itemsize*k,o),(a['count'],np.dtype(t).itemsize*k),(st,1)); return np.ascontiguousarray(r).view(t).reshape(a['count'],k)
    def local(s,i):
        n=s.j['nodes'][i]
        if 'matrix' in n: return np.array(n['matrix'],float).reshape(4,4).T
        t,q,c=n.get('translation',[0,0,0]),n.get('rotation',[0,0,0,1]),n.get('scale',[1,1,1]); x,y,z,w=q; R=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]]); M=np.eye(4); M[:3,:3]=R*np.array(c); M[:3,3]=t; return M
    def world(s,i): M=s.local(i); return s.world(s.par[i])@M if i in s.par else M
def parts(P,I): # connected pieces, places welded
    q=np.round(P/np.ptp(P,0).max()*2e5).astype(np.int64); _,w=np.unique(q,axis=0,return_inverse=True); from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components as cc; t=w.ravel()[I]; n=w.max()+1; e=np.concatenate([t[:,[0,1]],t[:,[1,2]]]); _,l=cc(coo_matrix((np.ones(len(e)),(e[:,0],e[:,1])),(n,n))); return l[t[:,0]]
