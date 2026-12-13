// Desktop-only relative controller. Not an absolute inertial positioning system.
use serde::Serialize;

type Vec3 = [f32; 3];
type Mat = [Vec3; 3];
const UP: Vec3 = [0., 0., 1.];
#[cfg(test)]
const I: Mat = [[1.,0.,0.],[0.,1.,0.],[0.,0.,1.]];
const LIMIT: Vec3 = [0.55, 0.28, 0.32];
const G: f32 = 9.80665;

fn norm(a: Vec3) -> f32 { dot(a,a).sqrt() }
fn dot(a: Vec3,b: Vec3) -> f32 { (0..3).map(|i|a[i]*b[i]).sum() }
fn add(a: Vec3,b: Vec3) -> Vec3 { std::array::from_fn(|i|a[i]+b[i]) }
fn sub(a: Vec3,b: Vec3) -> Vec3 { std::array::from_fn(|i|a[i]-b[i]) }
fn scale(a: Vec3,s: f32) -> Vec3 { a.map(|x|x*s) }
fn cross(a: Vec3,b: Vec3) -> Vec3 {
    [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
}
fn transpose(a: Mat) -> Mat { std::array::from_fn(|i|std::array::from_fn(|j|a[j][i])) }
fn apply(a: Mat,v: Vec3) -> Vec3 { a.map(|row|dot(row,v)) }
fn cap(a: Vec3,max: f32) -> Vec3 { scale(a,max/norm(a).max(max)) }
fn orientation(euler: Vec3, q: Option<[f32;4]>) -> Mat {
    if let Some([w,x,y,z])=q {
        return [[1.-2.*(y*y+z*z),2.*(x*y-z*w),2.*(x*z+y*w)],
                [2.*(x*y+z*w),1.-2.*(x*x+z*z),2.*(y*z-x*w)],
                [2.*(x*z-y*w),2.*(y*z+x*w),1.-2.*(x*x+y*y)]];
    }
    let [roll,pitch,yaw]=euler.map(f32::to_radians);
    let (sx,cx)=roll.sin_cos();
    let (sy,cy)=pitch.sin_cos();
    let (sz,cz)=yaw.sin_cos();
    [[cz*cy,cz*sy*sx-sz*cx,cz*sy*cx+sz*sx],
     [sz*cy,sz*sy*sx+cz*cx,sz*sy*cx-cz*sx],[-sy,cy*sx,cy*cx]]
}

#[derive(Clone, Copy)]
struct Basis { view: Mat, blade: Mat }
impl Basis {
    fn calibrate(sensor: Mat) -> Option<Self> {
        let [nx,ny,_]=transpose(sensor)[2];
        let horizontal=[nx,ny,0.];
        let length=norm(horizontal);
        if length<0.65 {return None;}
        // Neutral pose: sensor mounted on the blade face toward the player;
        // +X screen right, +Y up, +Z toward the player.
        let back=scale(horizontal,1./length);
        let view=[cross(UP,back),UP,back];
        Some(Self{view,blade:view.map(|axis|apply(transpose(sensor),axis))})
    }
    fn rotation(self,sensor: Mat) -> Mat {
        transpose(self.blade.map(|axis|apply(self.view,apply(sensor,axis))))
    }
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all="camelCase")]
pub struct Aim { pub native_offset_m: Vec3, pub rotation: Mat }
#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all="camelCase")]
pub struct Stroke {
    #[serde(flatten)]
    aim: Aim,
    age_ms: f64,
    power: f32,
    action: &'static str,
}
#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all="camelCase")]
pub struct Diagnostic {
    dt_ms:f32, linear_g:Vec3, velocity_mps:Vec3, still:bool, uncertain:bool,
}
#[derive(Clone, Copy, Debug, Serialize)]
pub struct Control { pub aim:Aim, pub stroke:Option<Stroke>, pub diagnostic:Diagnostic }

#[derive(Clone, Copy)]
struct Candidate { start:f64, peak_at:f64, peak:f32, angle:f32, motion:bool, aim:Aim }

// The accelerometer sees nearly the same thing at rest and at constant
// speed. Preserve short coasts; let a braking pulse (or a bounded timeout)
// end an episode instead of discarding velocity on the first quiet samples.
#[derive(Clone, Copy, Default)]
struct Axis {
    v:f32, prev:f32, noise:f32, direction:f32, last_signal:f64, braking:bool, blocked:bool,
}
impl Axis {
    fn step(&mut self,t:f64,dt:f32,raw:f32,gyro:f32,p:&mut f32,bound:f32) {
        let turn=(gyro/1800.).min(0.052);
        let threshold=(self.noise*2.4).clamp(0.017,0.032)+turn;
        let a=if turn>0.012 && raw.abs()<threshold {0.} else {raw};
        let signal=a.abs()>=threshold;
        if self.blocked {
            // The remainder of a braking pulse must not restart the paddle
            // backward. Permit a new move after it quiets or changes sign.
            if !signal || a*self.direction>0. {self.clear();}
            else {return;}
        }
        if self.direction==0. {
            if !signal {
                self.prev=a;
                if a.abs()<0.012 && gyro<10. {
                    self.noise+=(a.abs()-self.noise)*(dt*2.).min(0.15);
                }
                return;
            }
            self.direction=a.signum();
            self.prev=if self.prev*a>0. {self.prev} else {0.};
        }
        if a.abs()>=threshold*0.8 {
            self.last_signal=t;
            if a*self.direction < -threshold*0.7 {self.braking=true;}
            if a*self.direction > threshold {self.braking=false;}
        }
        let quiet_ms=t-self.last_signal;
        if quiet_ms>=780. || (self.braking && quiet_ms>=180. && self.v.abs()<0.11) {
            self.clear();return;
        }
        let old=self.v;
        let integrated=(old+(self.prev+a)*0.5*G*dt).clamp(-2.,2.);
        self.prev=a;
        if self.braking && integrated*self.direction<=0. {
            // Integrate only up to the instant the velocity reached zero.
            let stop_fraction=if old==0. {0.} else {(old/(old-integrated)).clamp(0.,1.)};
            *p=(*p+old*dt*stop_fraction*0.5).clamp(-bound,bound);
            self.v=0.;
            self.blocked=signal;
            if !signal {self.clear();}
            return;
        }
        self.v=integrated;
        let next=*p+(old+self.v)*0.5*dt;
        *p=next.clamp(-bound,bound);
        if next!=*p && self.v*next>0. {self.clear();}
    }
    fn clear(&mut self) {
        *self=Self{noise:self.noise,..Self::default()};
    }
    fn moving(self)->bool {self.direction!=0. && !self.blocked}
}

pub struct Tracker {
    basis:Option<Basis>, bias:Vec3, pos:Vec3, axes:[Axis;3],
    last_at:Option<f64>, quiet_since:Option<f64>, settle_since:Option<f64>,
    previous_gyro:f32, candidate:Option<Candidate>, armed:bool, last_stroke:f64,
}
impl Default for Tracker {
    fn default() -> Self {
        Self {basis:None,bias:[0.;3],pos:[0.;3],axes:[Axis::default();3],last_at:None,
            quiet_since:None, settle_since:None, previous_gyro:0.,
            candidate:None,armed:true,last_stroke:f64::NEG_INFINITY}
    }
}
impl Tracker {
    pub fn reset(&mut self) { *self=Self::default(); }

    pub fn sample(&mut self,t:f64,accel:Vec3,gyro:Vec3,euler:Vec3,q:Option<[f32;4]>) -> Option<Control> {
        if !t.is_finite() || accel.into_iter().chain(gyro).chain(euler).any(|v|!v.is_finite()) {
            return None;
        }
        let sensor=orientation(euler,q);
        let speed=norm(gyro);
        let world_accel=apply(sensor,accel);
        let measured=sub(world_accel,UP);
        let initially_still=speed<13. && (norm(accel)-1.).abs()<0.12 && norm(measured)<0.12;
        if self.basis.is_none() {
            if !initially_still {self.settle_since=None;return None;}
            let start=*self.settle_since.get_or_insert(t);
            if t-start<200. {return None;}
            self.basis=Basis::calibrate(sensor);
            if self.basis.is_none(){return None;}
            self.bias=cap(measured,0.08);
            self.last_at=Some(t);
        }
        let view=self.basis?;
        let gap=t-self.last_at.unwrap_or(t);
        if gap<0. {return None;}
        let interrupted=gap>190.;
        let dt=if interrupted {0.} else {(gap/1000.) as f32};
        self.last_at=Some(t);
        if interrupted {
            self.axes.iter_mut().for_each(Axis::clear);self.quiet_since=None;
            self.candidate=None;self.previous_gyro=0.;
        }
        let linear=apply(view.view,sub(measured,self.bias));
        let quiet=norm(linear)<0.024 && speed<15.;
        if quiet {self.quiet_since.get_or_insert(t);}else{self.quiet_since=None;}
        if dt>0. {
            for (i,bound) in LIMIT.into_iter().enumerate() {
                self.axes[i].step(t,dt,linear[i],speed,&mut self.pos[i],bound);
            }
        }
        let still=self.quiet_since.is_some_and(|q|t-q>=145.)
            && !self.axes.iter().any(|axis|axis.moving());
        if still && norm(linear)<0.008 {
            self.bias=cap(add(self.bias,scale(sub(measured,self.bias),(dt*0.55).min(0.1))),0.1);
        }
        let velocity=self.axes.map(|a|a.v);
        let aim=Aim{native_offset_m:self.pos,rotation:view.rotation(sensor)};
        // Swing is separate from translation: quiet moves still aim, and a wrist
        // flip alone can change the face without emitting a hit.
        let mut stroke=None;
        if speed<30. {self.armed=true;}
        if !self.armed || t-self.last_stroke<360. || speed<40. {
            self.candidate=None;
        } else if speed>=68. {
            let value=self.candidate.get_or_insert(Candidate{start:t,peak_at:t,peak:speed,angle:0.,motion:false,aim});
            if t-value.start>340. {self.candidate=None;}
            else {
                value.angle+=0.5*(speed+self.previous_gyro)*dt;
                value.motion|=norm(linear)>0.11 || norm(velocity)>0.22;
                if speed>=value.peak {value.peak=speed;value.peak_at=t;value.aim=aim;}
                if value.motion && value.peak>=92. && value.angle>=10. {
                    stroke=Some(Stroke{aim:value.aim,age_ms:(t-value.peak_at).min(180.),
                        power:((value.peak-85.)/240.).clamp(0.15,1.),action:"挥拍"});
                    self.last_stroke=t;self.armed=false;self.candidate=None;
                }
            }
        }
        self.previous_gyro=speed;
        Some(Control{aim,stroke,diagnostic:Diagnostic{dt_ms:dt*1000.,linear_g:linear,
            velocity_mps:velocity,still,uncertain:interrupted}})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const E:Vec3=[90.,0.,0.];
    fn feed(c:&mut Tracker,t:f64, linear:Vec3, gyro:Vec3, e:Vec3)->Option<Control>{
        let turn=orientation(e,None);
        let world=[linear[0],-linear[2],1.+linear[1]];
        c.sample(t,apply(transpose(turn),world),gyro,e,None)
    }
    fn prepared()->Tracker{
        let mut c=Tracker::default();
        assert!(feed(&mut c,0.,[0.;3],[0.;3],E).is_none());
        feed(&mut c,100.,[0.;3],[0.;3],E);
        feed(&mut c,200.,[0.;3],[0.;3],E).unwrap();
        feed(&mut c,300.,[0.;3],[0.;3],E);
        c
    }
    #[test]
    fn six_directions_at_10_and_50_hz_and_hold() {
        for dt in [20,100] {for axis in 0..3 {for direction in [-1.,1.] {
            let mut c=prepared();
            let mut a=[0.;3];
            let mut last=None;
            for ms in (dt..=600).step_by(dt) {
                a[axis]=if ms<=200 {direction*0.28} else if ms<=400 {-direction*0.28} else {0.};
                last=feed(&mut c,300.+ms as f64,a,[0.;3],E);
                assert!(last.unwrap().stroke.is_none());
            }
            let p=last.unwrap().aim.native_offset_m;
            assert!(p[axis]*direction>0.045,"axis {axis} direction {direction}, {dt}ms: {p:?}");
            for i in 0..3 {if i!=axis {assert!(p[i].abs()<0.005);}}
            let stop=feed(&mut c,1600.,[0.;3],[0.;3],E).unwrap();
            assert_eq!(stop.aim.native_offset_m,p);
        }}}
    }
    #[test]
    fn rest_noise_and_pure_flip_do_not_move_or_hit() {
        let mut c=prepared();
        for i in 4..12 {
            let q=(i as f32*2.).sin()*0.012;
            let r=feed(&mut c,(i*100) as f64,[q,-q,q],[0.;3],E).unwrap();
            assert_eq!(r.aim.native_offset_m,[0.;3]);
        }
        let old=feed(&mut c,1200.,[0.;3],[0.;3],E).unwrap();
        for i in 1..=6 {
            let out=feed(&mut c,1200.+i as f64*100.,[0.;3],[0.,0.,300.],[90.,0.,i as f32*30.]).unwrap();
            assert!(norm(out.aim.native_offset_m)<0.0001);
            assert!(out.stroke.is_none());
            if i==6 {assert_ne!(out.aim.rotation,old.aim.rotation);}
        }
    }
    #[test]
    fn swing_does_not_repeat_and_gap_does_not_teleport() {
        let mut c=prepared();
        let mut strokes=0;
        for i in 4..10 {
            let out=feed(&mut c,(i*100) as f64,[0.2,0.08,-0.25],[0.,170.,0.],E).unwrap();
            strokes+=out.stroke.is_some() as usize;
        }
        assert_eq!(strokes,1);
        let prior=feed(&mut c,1000.,[0.;3],[0.;3],E).unwrap().aim.native_offset_m;
        let delayed=feed(&mut c,2400.,[0.,0.,1.],[0.,170.,0.],E).unwrap();
        assert_eq!(prior,delayed.aim.native_offset_m);
        assert!(delayed.stroke.is_none());
    }
    #[test]
    fn pushes_keep_moving_during_coast_and_do_not_reverse_when_braking() {
        for dt in [20,100] { for phase in [1,dt/4,dt/2,dt-1] {
            for axis in 0..3 { for sign in [-1.,1.] {
                let mut c=prepared();
                // Average each sample interval of the exact analytic
                // acceleration, modeling a finite integration/readout window.
                let overlap=|lo:i32,hi:i32,start:i32,end:i32|
                    ((hi.min(end)-lo.max(start)).max(0) as f32)/(dt as f32);
                let mut peak=0.0_f32;
                let mut result=0.;
                for ms in (phase..=1700).step_by(dt as usize) {
                    let mut a=[0.;3];
                    a[axis]=sign*0.10*(overlap(ms-dt,ms,160,360)-overlap(ms-dt,ms,860,1060));
                    let out=feed(&mut c,300.+ms as f64,a,[0.;3],E).unwrap();
                    result=sign*out.aim.native_offset_m[axis];
                    peak=peak.max(result);
                    assert!(peak-result<0.015,"braking reversed at {dt}/{phase}/{axis}/{sign}: {peak} -> {result}");
                    if (630..750).contains(&ms) {
                        assert!(!out.diagnostic.still);
                        assert!(sign*out.diagnostic.velocity_mps[axis]>0.13);
                    }
                    assert!(out.stroke.is_none());
                }
                assert!((0.10..0.17).contains(&result),"{dt}/{phase}/{axis}/{sign}: {result}");
                let stop=feed(&mut c,2250.,[0.;3],[0.;3],E).unwrap();
                assert!((sign*stop.aim.native_offset_m[axis]-result).abs()<0.003);
            }}
        }}
    }
    #[test]
    fn low_acceleration_push_is_not_erased_at_either_sample_rate() {
        for dt in [20,100] {for phase in [1,dt/2,dt-1] {for axis in 0..3 {for sign in [-1.,1.] {
            let mut c=prepared();
            let mut result=0.;
            let mut peak=0.0_f32;
            let mut held=None;
            for ms in (phase..=3300).step_by(dt as usize) {
                let t=ms as f32/1000.-0.12;
                let mut a=[0.;3];
                let noise=(ms as f32*0.028).sin()*0.0015;
                a[axis]=sign*if (0.0..=2.3).contains(&t) {
                    (0.20*std::f32::consts::TAU/(2.3*2.3*G))*(std::f32::consts::TAU*t/2.3).sin()
                } else {0.}+noise;
                a[(axis+1)%3]=noise+0.005;
                let out=feed(&mut c,300.+ms as f64,a,[0.;3],E).unwrap();
                result=sign*out.aim.native_offset_m[axis];
                peak=peak.max(result);
                assert!(peak-result<0.012);
                assert!(out.aim.native_offset_m[(axis+1)%3].abs()<0.005);
                assert!(out.stroke.is_none());
                if ms>=2800 && held.is_none() {held=Some(result);}
            }
            assert!((0.10..0.24).contains(&result),"{dt}/{phase}/{axis}/{sign}: {result}");
            assert!((result-held.unwrap()).abs()<0.007);
        }}}}
    }
    #[test]
    fn sideways_mount_keeps_screen_axes() {
        let mut c=Tracker::default();
        let e=[90.,45.,0.];
        for n in [0.,100.,200.,300.] {feed(&mut c,n,[0.;3],[0.;3],e);}
        for i in 4..=7 {feed(&mut c,(i*100) as f64,[0.,0.24,0.],[0.;3],e);}
        let out=feed(&mut c,800.,[0.;3],[0.;3],e).unwrap();
        assert!(out.aim.native_offset_m[1]>0.04);
        assert!(out.aim.native_offset_m[0].abs()<0.005);
    }
    #[test]
    fn rail_clears_outward_velocity_then_reverses() {
        let mut c=prepared();
        for i in 4..18 {feed(&mut c,(i*100) as f64,[0.9,0.,0.],[0.;3],E);}
        let rail=feed(&mut c,1800.,[0.9,0.,0.],[0.;3],E).unwrap();
        assert_eq!(rail.aim.native_offset_m[0],LIMIT[0]);
        assert_eq!(rail.diagnostic.velocity_mps[0],0.);
        let mut back=rail;
        for i in 19..=22 {back=feed(&mut c,(i*100) as f64,[-0.9,0.,0.],[0.;3],E).unwrap();}
        assert!(back.aim.native_offset_m[0]<LIMIT[0]-0.05);
    }
    #[test]
    fn neutral_debug_identity() {
        let c=prepared();
        let m=c.basis.unwrap().rotation(orientation(E,None));
        for i in 0..3 {for j in 0..3 {assert!((m[i][j]-I[i][j]).abs()<1.0e-5);}}
    }
}
