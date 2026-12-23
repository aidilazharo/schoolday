import SwiftUI
import UIKit
import VisionKit
import AVFoundation
import Accessibility

struct NativeDeviceLinkScanButton:View {
    let enabled:Bool
    let onStart:()->Void
    let onCode:(String)->Void
    @Environment(\.scenePhase) private var phase
    private struct Ticket:Identifiable {let id:UUID}
    @State private var generation=UUID()
    @State private var scanner:Ticket?
    @State private var permissionTask:Task<Void,Never>?
    @State private var notice=""
    @State private var offerSettings=false
    @AccessibilityFocusState private var scannerFocused:Bool
    var body:some View {
        Button("Scan browser device-link QR"){start()}.disabled(!enabled || permissionTask != nil || scanner != nil)
            .sheet(item:$scanner){ticket in
                VStack(alignment:.leading,spacing:12){
                    Text("Scan your browser device-link code").font(.title2.bold()).accessibilityAddTraits(.isHeader).accessibilityFocused($scannerFocused)
                    Text("Only scan the code displayed on your own signed-out browser.")
                    Button("Cancel"){cancel()}
                    NativeDeviceLinkScanner{code in
                        guard generation==ticket.id,scanner?.id==ticket.id,enabled,phase != .background else{return}
                        cancel()
                        if let code{onCode(code);notice="Code scanned. Review before approving."}
                        else{notice="Scanner unavailable. Enter the one-time code instead."}
                    }
                }.padding().onAppear{scannerFocused=true}
            }
            .onChange(of:enabled){_,value in if !value{cancel()}}
            .onChange(of:phase){_,value in
                if value == .background{cancel()}
                else if value == .active && AVCaptureDevice.authorizationStatus(for:.video) != .denied{offerSettings=false}
            }
            .onDisappear{cancel()}
        if offerSettings {
            Button("Open iOS Camera Settings"){if let url=URL(string:UIApplication.openSettingsURLString){UIApplication.shared.open(url)}}
        }
        if !notice.isEmpty{Text(notice).font(.caption)}
    }
    private func cancel(){generation=UUID();permissionTask?.cancel();permissionTask=nil;scanner=nil}
    @MainActor private func start(){
        guard enabled,phase == .active,permissionTask==nil,scanner==nil else{return}
        onStart();generation=UUID();let ticket=generation;offerSettings=false;notice=""
        permissionTask=Task { @MainActor in
            defer{if generation==ticket{permissionTask=nil}}
            guard DataScannerViewController.isSupported else{notice="Scanner unavailable. Enter the one-time code instead.";return}
            if ChatCameraAccess(available:true,authorization:AVCaptureDevice.authorizationStatus(for:.video)) == .ask {
                _=await AVCaptureDevice.requestAccess(for:.video)
            }
            guard !Task.isCancelled,enabled,generation==ticket,phase != .background else{return}
            switch ChatCameraAccess(available:true,authorization:AVCaptureDevice.authorizationStatus(for:.video)){
            case .present where DataScannerViewController.isAvailable:scanner=Ticket(id:ticket)
            case .settings:offerSettings=true;notice="Camera access denied. Enable it in Settings or enter the code."
            default:notice="Scanner unavailable. Enter the one-time code instead."
            }
        }
    }
}
private struct NativeDeviceLinkScanner:UIViewControllerRepresentable {
    let result:(String?)->Void
    func makeCoordinator()->Coordinator{Coordinator(result)}
    func makeUIViewController(context:Context)->DataScannerViewController {
        let controller=DataScannerViewController(recognizedDataTypes:[.barcode(symbologies:[.qr])],recognizesMultipleItems:false)
        controller.delegate=context.coordinator
        DispatchQueue.main.async {
            guard !context.coordinator.finished else{return}
            do{try controller.startScanning()}catch{context.coordinator.finish(controller,nil)}
        }
        return controller
    }
    func updateUIViewController(_ uiViewController:DataScannerViewController,context:Context){}
    static func dismantleUIViewController(_ uiViewController:DataScannerViewController,coordinator:Coordinator){coordinator.finished=true;uiViewController.stopScanning()}
    final class Coordinator:NSObject,DataScannerViewControllerDelegate {
        let result:(String?)->Void
        var finished=false
        init(_ result:@escaping(String?)->Void){self.result=result}
        func finish(_ scanner:DataScannerViewController,_ value:String?){guard !finished else{return};finished=true;scanner.stopScanning();result(value)}
        func dataScanner(_ scanner:DataScannerViewController,didAdd addedItems:[RecognizedItem],allItems:[RecognizedItem]){
            for item in addedItems {
                guard case .barcode(let barcode)=item,let text=barcode.payloadStringValue,let code=NativeDeviceLinkCode.scanned(text) else{continue}
                finish(scanner,code);break
            }
        }
    }
}
