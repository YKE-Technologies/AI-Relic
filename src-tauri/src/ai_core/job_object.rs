//! Windows Job Object wrapper ensuring child sidecar processes (`llama-server.exe`)
//! are terminated by the OS kernel immediately if `ai-relic.exe` exits, crashes, or is killed.

use std::process::Child;

#[cfg(target_os = "windows")]
mod imp {
    use std::ffi::c_void;
    use std::os::windows::io::AsRawHandle;
    use std::process::Child;

    type Handle = *mut c_void;
    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS: u32 = 9;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;

    #[repr(C)]
    #[derive(Default)]
    struct JobObjectBasicLimitInformation {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    #[repr(C)]
    #[derive(Default)]
    struct IoCounters {
        read_operation_count: u64,
        write_operation_count: u64,
        other_operation_count: u64,
        read_transfer_count: u64,
        write_transfer_count: u64,
        other_transfer_count: u64,
    }

    #[repr(C)]
    #[derive(Default)]
    struct JobObjectExtendedLimitInformation {
        basic_limit_information: JobObjectBasicLimitInformation,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    extern "system" {
        fn CreateJobObjectW(lp_job_attributes: *mut c_void, lp_name: *const u16) -> Handle;
        fn SetInformationJobObject(
            h_job: Handle,
            job_object_information_class: u32,
            lp_job_object_information: *const c_void,
            cb_job_object_information_length: u32,
        ) -> i32;
        fn AssignProcessToJobObject(h_job: Handle, h_process: Handle) -> i32;
        fn CloseHandle(h_object: Handle) -> i32;
    }

    pub struct ProcessJobObject {
        handle: Handle,
    }

    // SAFETY: Win32 Job Object handles are kernel objects safe to move/access across threads
    // when synchronized by the owning Mutex<AiCoreRuntime>.
    unsafe impl Send for ProcessJobObject {}
    unsafe impl Sync for ProcessJobObject {}

    impl ProcessJobObject {
        pub fn attach_child(child: &Child) -> Result<Self, String> {
            let handle = unsafe { CreateJobObjectW(std::ptr::null_mut(), std::ptr::null()) };
            if handle.is_null() {
                return Err("CreateJobObjectW returned null".to_string());
            }
            let job = Self { handle };
            let mut info = JobObjectExtendedLimitInformation::default();
            info.basic_limit_information.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok = unsafe {
                SetInformationJobObject(
                    job.handle,
                    JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS,
                    &info as *const _ as *const c_void,
                    std::mem::size_of::<JobObjectExtendedLimitInformation>() as u32,
                )
            };
            if ok == 0 {
                return Err("SetInformationJobObject(KILL_ON_JOB_CLOSE) failed".to_string());
            }
            let child_handle = child.as_raw_handle() as Handle;
            let assigned = unsafe { AssignProcessToJobObject(job.handle, child_handle) };
            if assigned == 0 {
                return Err("AssignProcessToJobObject failed".to_string());
            }
            Ok(job)
        }
    }

    impl Drop for ProcessJobObject {
        fn drop(&mut self) {
            if !self.handle.is_null() {
                unsafe {
                    let _ = CloseHandle(self.handle);
                }
                self.handle = std::ptr::null_mut();
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use std::process::Child;

    pub struct ProcessJobObject;

    impl ProcessJobObject {
        pub fn attach_child(_child: &Child) -> Result<Self, String> {
            Ok(Self)
        }
    }
}

pub use imp::ProcessJobObject;

pub fn attach_sidecar_to_job(child: &Child) -> Option<ProcessJobObject> {
    match ProcessJobObject::attach_child(child) {
        Ok(job) => {
            crate::diagnostics::log_line(
                "INFO",
                "ai_core",
                "Attached llama-server sidecar to Windows Job Object (KILL_ON_JOB_CLOSE)",
            );
            Some(job)
        }
        Err(e) => {
            crate::diagnostics::log_line(
                "WARN",
                "ai_core",
                &format!("Could not attach llama-server to Job Object: {e}"),
            );
            None
        }
    }
}
