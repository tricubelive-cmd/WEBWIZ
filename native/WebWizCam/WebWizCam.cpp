// WebWizCam.exe - creates the "WebWiz Camera" Media Foundation virtual camera and keeps it alive
// while its parent (WebWiz) holds our stdin open. Prints "OK" or "ERR <step> 0x<hr>" on stdout.
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfvirtualcamera.h>
#include <stdio.h>

#pragma comment(lib, "mf.lib")
#pragma comment(lib, "mfplat.lib")
#pragma comment(lib, "mfuuid.lib")
#pragma comment(lib, "mfsensorgroup.lib")
#pragma comment(lib, "ole32.lib")

static const GUID CLSID_WebWizCam = { 0x46abb2d5,0x6cbc,0x4224,{0x88,0x31,0x75,0x1d,0xbf,0x4c,0x63,0x7a} };

static int Fail(const char* step, HRESULT hr)
{
	printf("ERR %s 0x%08X\n", step, (unsigned)hr);
	fflush(stdout);
	return 1;
}

int wmain()
{
	// keep the frame file in the cache instead of flushing it to disk all the time
	SetFileAttributesW(L"C:\\ProgramData\\WebWiz\\frame.bin", FILE_ATTRIBUTE_TEMPORARY);
	HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
	if (FAILED(hr)) return Fail("CoInitializeEx", hr);
	hr = MFStartup(MF_VERSION);
	if (FAILED(hr)) return Fail("MFStartup", hr);

	wchar_t clsid[64];
	StringFromGUID2(CLSID_WebWizCam, clsid, 64);

	IMFVirtualCamera* vcam = nullptr;
	hr = MFCreateVirtualCamera(MFVirtualCameraType_SoftwareCameraSource, MFVirtualCameraLifetime_Session,
		MFVirtualCameraAccess_CurrentUser, L"WebWiz Camera", clsid, nullptr, 0, &vcam);
	if (FAILED(hr)) return Fail("MFCreateVirtualCamera", hr);

	hr = vcam->Start(nullptr);
	if (FAILED(hr)) return Fail("Start", hr);

	printf("OK\n");
	fflush(stdout);

	// wait until WebWiz closes our stdin (or sends 'q')
	HANDLE in = GetStdHandle(STD_INPUT_HANDLE);
	char buf[64];
	DWORD n = 0;
	while (ReadFile(in, buf, sizeof(buf), &n, nullptr) && n > 0)
	{
		if (buf[0] == 'q') break;
	}

	vcam->Remove();
	vcam->Release();
	MFShutdown();
	return 0;
}
